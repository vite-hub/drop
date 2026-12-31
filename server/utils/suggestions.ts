import { and, eq, isNull } from "drizzle-orm"
import type { H3Event } from "vite-hub/server"
import { HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { AgentMetadata } from "#shared/agent"
import { joinFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { applySuggestion, replaceSuggestion, suggestionMatches } from "#shared/suggestion"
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

async function applyMappedSuggestion(
  body: string,
  quote: string,
  suggestion: string,
  anchor: NonNullable<ReturnType<typeof mappedAnchor>>,
  dropId: string,
) {
  const conflict = { error: "Couldn't identify the suggested text in Markdown. Edit the doc instead." }
  const [root, ...path] = (anchor.inheritedFrom ? "article" : anchor.selector).split(" > ")
  if (root !== "article") return conflict
  if (!path.length) quote = quote.trim().replace(/\s+/g, " ")
  const { parseMarkdown, textContent } = await import("./markdown-document")
  async function block(source: string) {
    const { nodes } = await parseMarkdown(source)
    if (!path.length) return nodes.map(textContent).join(" ").replace(/\s+/g, " ").trim()
    let children = [...nodes]
    let parent = ""
    for (const [depth, segment] of path.entries()) {
      const part = /^(\w+)(?::nth-of-type\((\d+)\))?$/.exec(segment)
      if (!part) return
      const [, tag, occurrence] = part
      if (!tag) return
      const blocks = children.filter((node) => Array.isArray(node) && node[0] === tag)
      if (
        !blocks.length &&
        (parent === "li" || parent === "blockquote") &&
        segment === "p" &&
        depth === path.length - 1
      )
        break
      const target = blocks[Number(occurrence ?? 1) - 1]
      if (!Array.isArray(target)) return
      const [, , ...nested] = target
      children = nested
      parent = tag
    }
    return children.map(textContent).join("")
  }
  const text = await block(body)
  if (!text) return conflict
  const { prefix = "", suffix = "" } = path.length || anchor.inheritedFrom ? (anchor.quoteContext ?? {}) : {}
  const context = prefix + quote + suffix
  if (anchor.inheritedFrom) {
    // An ordinal from an older publication cannot identify the surviving occurrence.
    if (!prefix && !suffix) return conflict
    const previous = await findDropAt(dropId, anchor.inheritedFrom)
    if (!previous?.blobKey) return conflict
    const original = await block(splitFrontmatter(await readText(previous.blobKey)).body)
    if (!original?.includes(context) || original.indexOf(context) !== original.lastIndexOf(context)) return conflict
  }
  const at = text.indexOf(context)
  if (at < 0 || at !== text.lastIndexOf(context)) return conflict
  let start = at + prefix.length
  const matches = suggestionMatches(body, quote)
  if (!matches.length) return conflict
  const marker = "\uE000"
  if (body.includes(marker) || matches.length > 10000) return conflict
  let cursor = 0
  const chunks = matches.map((match, index) => {
    const before = body.slice(cursor, match.index)
    cursor = match.index + match[0].length
    return before + marker + index + marker
  })
  const marked = await block(chunks.join("") + body.slice(cursor))
  if (!marked) return conflict
  let index = -1
  const restored = marked.replace(new RegExp(marker + "(\\d+)" + marker, "g"), (_, id: string, offset: number) => {
    if (offset === start) index = Number(id)
    start += 2 * marker.length + id.length - quote.length
    return quote
  })
  const match = matches[index]
  if (!match || restored !== text) return conflict
  return replaceSuggestion(body, match, suggestion)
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
    ? await applyMappedSuggestion(body, quote, suggestion, anchor, drop.id)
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
