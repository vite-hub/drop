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
  if (mappedAnchor(thread, drop.version) === null)
    throw new HTTPError({ status: 409, statusText: "The suggested text is detached from this version." })
  const applied = applySuggestion(body, quote, suggestion, thread.meta.label)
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
