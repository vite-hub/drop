import { and, eq, gte } from "drizzle-orm"
import type { H3Event } from "h3"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { dropApprovals, dropPicks } from "../databases/default/index"
import { writtenSince } from "./comments"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"
import { seal, unseal } from "./review"

export const WATCH_MS = 2 * 3_600_000
const Key = v.object({ d: v.string(), since: v.number(), exp: v.number() })

export async function watchCommand(
  event: H3Event,
  drop: Pick<DropRow, "id" | "ownerId">,
  who: Identity,
  since: number,
) {
  if (who.actorKind !== "agent" || who.userId !== drop.ownerId) return undefined
  const key = await seal(event, "watch", { d: drop.id, since, exp: since + WATCH_MS })
  const url = new URL(`/api/drops/${drop.id}/watch`, event.url.origin)
  url.searchParams.set("key", key)
  return `URL='${url.href}'; F=$(mktemp); for i in $(seq 345); do c=$(curl -s -m 20 -o "$F" -w '%{http_code}' "$URL") || c=000; case $c in 204|000|5*) sleep 20;; *) cat "$F"; echo; rm -f "$F"; exit;; esac; done; rm -f "$F"; echo "No comment in 2 h. Stop watching."`
}

export const WATCH_HINT =
  "Run this in the background with your longest timeout, then end your turn. When it prints a line, call read_drop, then reply or publish: that returns a fresh command. A comment read_drop doesn't list is on a resolved thread: pass resolved: true. On \"Stop watching\", don't start it again."

export const watchKey = (event: H3Event, key: string) => unseal(event, "watch", Key, key)

export async function ownerActsSince(drop: DropRow, since: number) {
  const owner = drop.ownerId
  const [comments, [approval], [pick]] = await Promise.all([
    writtenSince(drop, owner, since),
    db
      .select({ version: dropApprovals.version })
      .from(dropApprovals)
      .where(and(eq(dropApprovals.dropId, drop.id), eq(dropApprovals.userId, owner), gte(dropApprovals.at, since)))
      .limit(1),
    db
      .select({ id: dropPicks.questionId })
      .from(dropPicks)
      .where(and(eq(dropPicks.dropId, drop.id), eq(dropPicks.userId, owner), gte(dropPicks.at, since)))
      .limit(1),
  ])
  const acts = [
    comments.length ? `commented (${comments.map((n) => `#${n}`).join(", ")})` : "",
    approval ? `approved version ${approval.version}` : "",
    pick ? "answered a decision" : "",
  ].filter(Boolean)
  if (!acts.length) return null
  const last = acts.pop()
  return `Owner ${acts.length ? `${acts.join(", ")} and ${last}` : last}. Call read_drop ${drop.id}.`
}
