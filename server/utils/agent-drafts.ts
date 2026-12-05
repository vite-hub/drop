import { type H3Event, HTTPError } from "h3"
import * as v from "valibot"
import { blob } from "vite-hub/blob"
import { notifyRealtimeRoom } from "vite-hub/realtime/server"
import { findDrop, findDropByRef, permissions, requireBase } from "./drops"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { refreshLatest } from "./live-drafts"
import { background } from "./logs"
import { draftBurst, PUBLISH_BURST } from "./publish-burst"
import { MAX_FILE_BYTES } from "#shared/schemas"

export const AGENT_DRAFT_IDLE_MS = 10 * 60_000
const PREFIX = "previews/"
const previewPath = (id: string) => `${PREFIX}${id}.md`

export const AgentDraftInput = v.object({
  previous: v.pipe(v.string(), v.minLength(1), v.description("Id or link of the Markdown doc you write the next version of.")),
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
})

export type AgentDraft = { rev: number; base: number; updatedAt: number }

const fresh = (uploadedAt: Date, at = Date.now()) => at - uploadedAt.getTime() < AGENT_DRAFT_IDLE_MS

export async function agentDraft(drop: Pick<DropRow, "id" | "kind" | "version">): Promise<AgentDraft | null> {
  if (drop.kind !== "markdown") return null
  const [error, file] = await blob.head(previewPath(drop.id))
  if (error?.code === "BLOB_NOT_FOUND") return null
  if (error) throw error
  if (!file) return null
  const draft = { rev: Number(file.customMetadata.rev), base: Number(file.customMetadata.base) }
  if (draft.base !== drop.version || !Number.isInteger(draft.rev) || !fresh(file.uploadedAt)) return null
  return { ...draft, updatedAt: file.uploadedAt.getTime() }
}

export async function readAgentDraft(drop: Pick<DropRow, "id" | "kind" | "version">) {
  const draft = await agentDraft(drop)
  if (!draft) return null
  const [error, file] = await blob.get(previewPath(drop.id))
  if (error?.code === "BLOB_NOT_FOUND") return null
  if (error) throw error
  if (!file) return null
  return { ...draft, markdown: await file.text() }
}

export async function writeAgentDraft(
  who: Identity,
  input: { id: string; base: number; markdown: string },
  event: H3Event,
): Promise<AgentDraft & { id: string; started: boolean }> {
  const found = await findDropByRef(input.id, event)
  const drop = found?.head ? await findDrop(found.id, event) : found
  if (!drop || !permissions(drop, who).edit)
    throw new HTTPError({ status: 404, message: `No drop you can publish to with id ${input.id}.` })
  if (drop.kind !== "markdown")
    throw new HTTPError({ status: 400, message: `${drop.id} is a ${drop.kind}: only a Markdown doc takes a draft.` })
  requireBase(drop, input.base)
  const decision = await draftBurst(event, drop.id, who.userId)
  if (!decision.allowed) {
    const retryAfter = Math.ceil(decision.retryAfter ?? 60) || 60
    throw new HTTPError({
      status: 429,
      message: `At most ${PUBLISH_BURST} drafts a minute: send the next one in ${retryAfter} seconds, with the whole Markdown so far.`,
      headers: { "Retry-After": String(retryAfter) },
    })
  }
  const before = await agentDraft(drop)
  const rev = (before?.rev ?? 0) + 1
  const [error] = await blob.put(previewPath(drop.id), input.markdown, {
    contentType: "text/markdown; charset=utf-8",
    customMetadata: { rev: String(rev), base: String(drop.version) },
  })
  if (error) throw error
  if (!before) await refreshLatest(drop.id)
  // Workaround: vite-hub/vitehub#6306
  await notifyRealtimeRoom("latest", drop.id, { type: "draft", rev })
  return { id: drop.id, rev, base: drop.version, updatedAt: Date.now(), started: !before }
}

export async function clearAgentDraft(id: string) {
  const [error] = await blob.delete([previewPath(id)])
  if (error) background.warn({ action: "agent-draft-cleanup", drop: id, error: String(error) })
}

export async function cleanupIdleAgentDrafts(at: Date) {
  const idle: string[] = []
  let cursor: string | undefined
  do {
    const [error, page] = await blob.list({ prefix: PREFIX, cursor })
    if (error) throw error
    for (const file of page.blobs)
      if (file.pathname.startsWith(PREFIX) && !fresh(file.uploadedAt, at.getTime())) idle.push(file.pathname)
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  if (!idle.length) return { deleted: 0 }
  const [error] = await blob.delete(idle)
  if (error) throw error
  await Promise.all(idle.map((path) => refreshLatest(path.slice(PREFIX.length, -".md".length))))
  return { deleted: idle.length }
}
