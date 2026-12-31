import * as v from "valibot"
import { blob } from "vite-hub/blob"
import { isRealtimeAvailable } from "vite-hub/realtime/server"
import { type H3Event, HTTPError } from "vite-hub/server"
import { actorOf, agentOf, sessionThreadOf } from "./comments"
import { recordAction } from "./drop-actions"
import { findDrop, findDropByRef, permissions, requireBase } from "./drops"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { notifyLatestDraft, refreshLatest } from "./live-drafts"
import { background } from "./logs"
import { draftBurst, PUBLISH_BURST } from "./publish-burst"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { MAX_FILE_BYTES } from "#shared/schemas"

export const AGENT_DRAFT_IDLE_MS = 10 * 60_000
const PREFIX = "previews/"
const previewPath = (id: string) => `${PREFIX}${id}.json`

export const AgentDraftInput = v.object({
  previous: v.pipe(
    v.string(),
    v.minLength(1),
    v.description("Id or link of the Markdown doc you write the next version of."),
  ),
  base: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.description("The version you read with read_drop and build on, as publish's base."),
  ),
  markdown: v.pipe(
    v.string(),
    v.maxLength(MAX_FILE_BYTES),
    v.description("The whole Markdown of the next version so far, not only what changed since the last call."),
  ),
  agent: v.optional(WriterAgentInput),
})

const AgentDraftSchema = v.object({
  rev: v.number(),
  base: v.number(),
  updatedAt: v.number(),
  markdown: v.string(),
  author: v.object({ id: v.string(), name: v.string(), image: v.nullable(v.string()) }),
  agent: v.nullable(
    v.object({
      name: v.string(),
      image: v.nullable(v.string()),
      via: v.optional(v.string()),
      model: v.optional(v.string()),
      thread: v.optional(v.string()),
    }),
  ),
})
export type AgentDraft = v.InferOutput<typeof AgentDraftSchema>

const fresh = (updatedAt: number, at = Date.now()) => at - updatedAt < AGENT_DRAFT_IDLE_MS

export async function readAgentDraft(drop: Pick<DropRow, "id" | "kind" | "version">): Promise<AgentDraft | null> {
  if (drop.kind !== "markdown") return null
  const [error, file] = await blob.get(previewPath(drop.id))
  if (error?.code === "BLOB_NOT_FOUND") return null
  if (error) throw error
  if (!file) return null
  const parsed = v.safeParse(AgentDraftSchema, JSON.parse(await file.text()))
  if (!parsed.success) return null
  const draft = parsed.output
  return draft.base === drop.version && fresh(draft.updatedAt) ? draft : null
}

export async function writeAgentDraft(
  who: Identity,
  input: v.InferOutput<typeof AgentDraftInput>,
  event: H3Event,
): Promise<{ id: string; rev: number; base: number; started: boolean }> {
  if (!isRealtimeAvailable())
    throw new HTTPError({
      status: 501,
      message: "This Drop runs without Realtime, so nobody could watch a draft: publish the next version instead.",
    })
  const found = await findDropByRef(input.previous, event)
  const drop = found?.head ? await findDrop(found.id, event) : found
  if (!drop || !permissions(drop, who).edit)
    throw new HTTPError({ status: 404, message: `No drop you can publish to with id ${input.previous}.` })
  if (drop.kind !== "markdown")
    throw new HTTPError({ status: 400, message: `${drop.id} is a ${drop.kind}: only a Markdown doc takes a draft.` })
  requireBase(drop, input.base)
  const retryAfter = await draftBurst(event, drop.id, who.userId)
  if (retryAfter) {
    throw new HTTPError({
      status: 429,
      message: `At most ${PUBLISH_BURST} drafts a minute: send the next one in ${retryAfter} seconds, with the whole Markdown so far.`,
      headers: { "Retry-After": String(retryAfter) },
    })
  }
  const before = await readAgentDraft(drop)
  const declared = agentMetadata(input.agent)
  const draft: AgentDraft = {
    rev: (before?.rev ?? 0) + 1,
    base: drop.version,
    updatedAt: Date.now(),
    markdown: input.markdown,
    author: { id: who.userId, name: who.name, image: who.image },
    agent: agentOf(actorOf(who, declared), sessionThreadOf(declared)),
  }
  const [error] = await blob.put(previewPath(drop.id), JSON.stringify(draft), {
    contentType: "application/json; charset=utf-8",
  })
  if (error) throw error
  await recordAction(drop, who, before ? "draft" : "start-draft", declared, draft.updatedAt)
  if (!before) await refreshLatest(drop.id)
  await notifyLatestDraft(drop.id, draft.rev)
  return { id: drop.id, rev: draft.rev, base: draft.base, started: !before }
}

export async function clearAgentDraft(id: string) {
  const [error] = await blob.delete([previewPath(id)])
  if (error) background.warn({ action: "agent-draft-cleanup", drop: id, error: String(error) })
}

export async function cleanupIdleAgentDrafts(at: Date) {
  const idle: string[] = []
  let cursor: string | null = null
  do {
    const [error, page] = await blob.list({ prefix: PREFIX, cursor })
    if (error) throw error
    for (const file of page.items)
      if (file.pathname.startsWith(PREFIX) && !fresh(file.uploadedAt.getTime(), at.getTime())) idle.push(file.pathname)
    cursor = page.cursor
  } while (cursor)
  const deleted: string[] = []
  const failures: unknown[] = []
  await Promise.all(
    idle.map(async (path) => {
      const [unread, file] = await blob.head(path)
      if (unread && unread.code !== "BLOB_NOT_FOUND") failures.push(unread)
      if (!file || fresh(file.uploadedAt.getTime(), at.getTime())) return
      const [error] = await blob.delete([path])
      if (error) failures.push(error)
      else deleted.push(path)
    }),
  )
  await Promise.all(deleted.map((path) => refreshLatest(path.slice(PREFIX.length, -".json".length))))
  if (failures.length) throw failures[0]
  return { deleted: deleted.length }
}
