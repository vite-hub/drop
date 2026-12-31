import { and, eq, isNull } from "drizzle-orm"
import type { H3Event } from "vite-hub/server"
import { HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { AgentMetadata } from "#shared/agent"
import { joinFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { applySuggestion } from "#shared/suggestion"
import { suggestionAcceptances } from "../databases/default/index"
import { type DropThread, mappedAnchor, setResolved } from "./comments"
import { liveRevision } from "./drops/revision"
import { createDocDrop, type DropRow, findDropAt, permissions, readText } from "./drops"
import type { Identity } from "./identity"

const acceptedNote = (thread: DropThread) => `Accepted suggestion #${thread.n}`

function requireSuggestion(drop: DropRow | null, thread: DropThread | null, who: Identity | null) {
  if (
    !thread ||
    thread.meta.suggestion === null ||
    !thread.meta.quote ||
    !drop ||
    thread.meta.dropId !== drop.id ||
    !who ||
    drop.kind !== "markdown" ||
    !drop.blobKey ||
    !permissions(drop, who).edit
  )
    throw new HTTPError({ status: 404, statusText: "You can't accept this suggestion." })
  return { drop, thread, who, blobKey: drop.blobKey, quote: thread.meta.quote, suggestion: thread.meta.suggestion }
}

async function acceptanceOf(drop: DropRow, thread: DropThread) {
  const [receipt] = await db
    .select()
    .from(suggestionAcceptances)
    .where(and(eq(suggestionAcceptances.threadId, thread.id), eq(suggestionAcceptances.dropId, drop.id)))
    .limit(1)
  return receipt
}

export async function appliedSuggestionIds(dropId: string) {
  const receipts = await db
    .select({ id: suggestionAcceptances.threadId })
    .from(suggestionAcceptances)
    .where(and(eq(suggestionAcceptances.dropId, dropId), isNull(suggestionAcceptances.undoneVersion)))
  return new Set(receipts.map(({ id }) => id))
}

// Verify the source span against the rendered block. A second occurrence may be
// the only literal match in Markdown when formatting splits the intended quote.
async function applyMappedSuggestion(
  body: string,
  quote: string,
  suggestion: string,
  anchor: NonNullable<ReturnType<typeof mappedAnchor>>,
) {
  const conflict = { error: "Couldn't identify the suggested text in Markdown. Edit the doc instead." }
  const path = /^article > (p|h[1-6])(?::nth-of-type\((\d+)\))?$/.exec(anchor.selector)
  if (!path) return conflict
  const [, tag, occurrence] = path
  const { parseMarkdown, textContent } = await import("./markdown-document")
  async function block(source: string) {
    const { nodes } = await parseMarkdown(source)
    const blocks = nodes.filter((node) => Array.isArray(node) && node[0] === tag)
    const target = blocks[Number(occurrence ?? 1) - 1]
    return target && textContent(target)
  }
  const text = await block(body)
  if (!text) return conflict
  const { prefix = "", suffix = "" } = anchor.quoteContext ?? {}
  const context = prefix + quote + suffix
  const at = text.indexOf(context)
  if (at < 0 || at !== text.lastIndexOf(context)) return conflict
  const start = at + prefix.length
  const marker = crypto.randomUUID()
  const probe = applySuggestion(body, quote, marker, null)
  if (
    "error" in probe ||
    (await block(probe.body)) !== text.slice(0, start) + marker + text.slice(start + quote.length)
  )
    return conflict
  return applySuggestion(body, quote, suggestion, null)
}

export async function acceptSuggestion(
  row: DropRow | null,
  found: DropThread | null,
  identity: Identity | null,
  event: H3Event,
  agent?: AgentMetadata,
) {
  const { drop, thread, who, blobKey, quote, suggestion } = requireSuggestion(row, found, identity)
  if (thread.status === "resolved")
    throw new HTTPError({ status: 409, statusText: "This suggestion is already resolved." })
  await requireRateLimit(event, "drop-version", { key: `${drop.id}:${who.userId}`, limit: 20, window: "1m" })
  const accepted = await acceptanceOf(drop, thread)
  if (accepted && accepted.undoneVersion === null) {
    if (accepted.threadUpdatedAt === thread.updatedAt) return finish(drop)
    throw new HTTPError({
      status: 409,
      statusText: "This suggestion was already applied. Read the thread before addressing its follow-up.",
    })
  }
  const { frontmatter, body } = splitFrontmatter(await readText(blobKey))
  const anchor = mappedAnchor(thread, drop.version)
  if (anchor === null)
    throw new HTTPError({ status: 409, statusText: "The suggested text is detached from this version." })
  const applied = anchor
    ? await applyMappedSuggestion(body, quote, suggestion, anchor)
    : applySuggestion(body, quote, suggestion, thread.meta.label)
  if ("error" in applied) throw new HTTPError({ status: 409, statusText: applied.error })
  const next = await createDocDrop(
    who,
    {
      filename: drop.filename,
      bytes: new TextEncoder().encode(joinFrontmatter(frontmatter, applied.body)),
      supersedes: drop.id,
      base: drop.version,
      agent,
      revision: liveRevision(drop),
      acceptedSuggestion: { id: thread.id, updatedAt: thread.updatedAt },
      note: acceptedNote(thread),
    },
    event,
  )
  return finish(next)

  async function finish(version: DropRow) {
    const resolved = Boolean(await setResolved(thread, true, who, agent, thread.updatedAt))
    return { version, resolved }
  }
}

export async function undoSuggestion(
  row: DropRow | null,
  found: DropThread | null,
  identity: Identity | null,
  event: H3Event,
) {
  const { drop, thread, who } = requireSuggestion(row, found, identity)
  const accepted = await acceptanceOf(drop, thread)
  if (accepted?.undoneVersion != null && thread.status === "resolved") {
    await setResolved(thread, false, who)
    return drop
  }
  if (
    (!accepted && thread.status !== "resolved") ||
    drop.note !== acceptedNote(thread) ||
    drop.version < 2 ||
    (accepted && (accepted.version !== drop.version || accepted.undoneVersion !== null))
  )
    throw new HTTPError({ status: 409, statusText: "This suggestion's version isn't the latest anymore." })
  await requireRateLimit(event, "drop-version", { key: `${drop.id}:${who.userId}`, limit: 20, window: "1m" })
  const before = await findDropAt(drop.id, drop.version - 1, event)
  if (!before?.blobKey) throw new HTTPError({ status: 409, statusText: "The version before it is gone." })
  const next = await createDocDrop(
    who,
    {
      filename: drop.filename,
      bytes: new TextEncoder().encode(await readText(before.blobKey)),
      supersedes: drop.id,
      base: drop.version,
      revision: liveRevision(drop),
      undoneSuggestionId: thread.id,
      note: `Undid suggestion #${thread.n}`,
    },
    event,
  )
  if (thread.status === "resolved") await setResolved(thread, false, who)
  return next
}
