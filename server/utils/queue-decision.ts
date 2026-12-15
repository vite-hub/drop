import { and, eq } from "drizzle-orm"
import { db } from "vite-hub/database"
import { type H3Event, HTTPError } from "vite-hub/server"
import { dropDecisionKeys, inboxFollows } from "../databases/default/index"
import { dropLine, mcpDrop } from "../mcp/format"
import { type DropRow, findDrop, permissions, toSummary } from "./drops"
import type { Identity } from "./identity"
import { modeFor } from "./share"

export async function requirePrivateQueue(who: Identity, folder: DropRow | null | undefined) {
  if (
    folder?.kind === "folder" &&
    folder.share === "private" &&
    modeFor(folder) === "personal" &&
    !folder.teamFolder &&
    folder.ownerId === who.userId &&
    !folder.expired &&
    permissions(folder, who).view
  ) {
    const [follow] = await db
      .select({ queue: inboxFollows.queue })
      .from(inboxFollows)
      .where(and(eq(inboxFollows.userId, who.userId), eq(inboxFollows.dropId, folder.id)))
    if (follow?.queue) return
  }
  throw new HTTPError({ status: 403, message: "Choose a private folder you own and follow as an Inbox queue." })
}

export async function existingDecision(who: Identity, key: string, event: H3Event) {
  const [match] = await db
    .select({ id: dropDecisionKeys.dropId })
    .from(dropDecisionKeys)
    .where(and(eq(dropDecisionKeys.ownerId, who.userId), eq(dropDecisionKeys.key, key)))
  if (!match) return
  const row = await findDrop(match.id, event)
  if (!row || row.ownerId !== who.userId || row.expired || !permissions(row, who).view)
    throw new HTTPError({
      status: 409,
      message: "This decision already exists but is unavailable. Check Trash before continuing.",
    })
  const drop = mcpDrop(toSummary(row), event.url.origin, row)
  return {
    text: `This decision already exists. Nothing changed. Read the current version before editing.\n${dropLine(drop)}`,
    result: { ...drop, reused: true },
  }
}
