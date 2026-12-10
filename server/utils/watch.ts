import { and, desc, eq, gte, inArray, isNull, ne, type SQL, type SQLWrapper, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { linkedDropId } from "#shared/links"
import { DROP_KINDS } from "#shared/types"
import { dropApprovals, dropPicks, drops as dropsTable } from "../databases/default/index"
import { ownerCommentsSince } from "./comments"
import { type DropRow, findDrop, findDropByRef, findDrops, listDrops } from "./drops"
import type { Identity } from "./identity"
import { seal, unseal } from "./review"

const WATCH_MS = 2 * 3_600_000
export const WATCH_EVENTS = ["comment", "approval", "decision"] as const
export type WatchEvent = (typeof WATCH_EVENTS)[number]
export const MAX_WATCHED = 20
const KEY_BUDGET = 3000

const Key = v.object({
  u: v.string(),
  d: v.array(v.string()),
  f: v.optional(v.string()),
  e: v.array(v.picklist(WATCH_EVENTS)),
  since: v.number(),
  exp: v.number(),
  s: v.optional(v.array(v.string())),
})
export type WatchKey = v.InferOutput<typeof Key>

const WATCH_WAKE =
  "Use a detached poller only if your harness can send a message to the session that started the watch. Start it detached from your harness (setsid or nohup, or systemd-run --user where there is one), never as a background task your turn waits on, and have it wake you on the first 200 by running your harness's command that sends a message to your session, with the body. Then end your turn, so your user sees you done while it polls. If you can't wake yourself that way but a helper can message your session, a helper agent whose only job is the watch waits on the process and wakes you with the body. Some harnesses kill a helper's processes when it finishes or is archived. If neither wake-up is available, tell your user to ask you to check back; don't promise automatic follow-up."

export const WATCH_HOW_TO = [
  "The URL watches drops you own for what their owner, your user, does: comment, approve, or answer a decision. It lasts 2 hours and is read-only.",
  "Request it in a loop from a process you write yourself, with &wait=25 added to the URL: the server holds each request up to 25 s until there is news. 204: nothing yet, wait 15 s before retrying. 200: one text line per drop with news. 410: stop watching and don't restart. Anything else: wait 10 s, then request again.",
  "Exit that process on the first 200 and print its body.",
  WATCH_WAKE,
  "Then call read_drop for each drop it names (resolved: true if the comment isn't listed). To keep watching, poll the Next URL the body ends with: it skips what this one reported.",
].join("\n")

const WATCH_POLL = `Request it in a loop with &wait=25 added (the server holds each request up to 25 s) from a process you write, which exits on the first 200 and prints it (204: nothing yet, wait 15 s before retrying; 410: stop watching; any other status: wait 10 s). ${WATCH_WAKE} Then call read_drop, with resolved: true if the comment isn't listed, and request the Next URL the body ends with, plus &wait=25, to keep watching.`

export async function mintWatch(
  event: H3Event,
  who: Identity,
  { drops = [], folder, events }: { drops?: string[]; folder?: string; events?: readonly WatchEvent[] },
  since = Date.now(),
) {
  if (who.actorKind !== "agent") throw new HTTPError({ status: 403, message: "Only an agent watches drops." })
  if (!drops.length && !folder) throw new HTTPError({ status: 400, message: "Name drops, a folder, or both." })
  if (drops.length > MAX_WATCHED) throw new HTTPError({ status: 400, message: `Watch up to ${MAX_WATCHED} drops.` })
  const mine = async (ref: string) => {
    const found = (await findDropByRef(ref, event)) ?? undefined
    if (!live(found, who.userId))
      throw new HTTPError({ status: 404, message: `No drop ${ref} of yours to watch. Only a drop's owner watches it.` })
    return found
  }
  const [rows, inside] = await Promise.all([Promise.all(drops.map(mine)), folder ? mine(folder) : undefined])
  if (inside && inside.kind !== "folder") throw new HTTPError({ status: 400, message: `${folder} isn't a folder.` })
  const linked = await Promise.all(
    rows.map(async (row) => {
      const alias = aliasOf(row, event)
      return alias && live((await findDrop(alias, event)) ?? undefined, who.userId) ? [alias] : []
    }),
  )
  return watchUrl(event, {
    u: who.userId,
    d: [...new Set([...rows.map((row) => row.id), ...linked.flat()])],
    ...(inside ? { f: inside.id } : {}),
    e: events ? [...new Set(events)] : [...WATCH_EVENTS],
    since,
    exp: Date.now() + WATCH_MS,
  })
}

async function watchUrl(event: H3Event, key: WatchKey) {
  const url = new URL("/api/watch", event.url.origin)
  url.searchParams.set("key", await seal(event, "watch", key))
  return url.href
}

export function nextWatch(event: H3Event, key: WatchKey, all: Act[]) {
  const tags = new Set(all.map((act) => act.tag))
  const carried = (key.s ?? []).filter((tag) => !tags.has(tag))
  return fitted(
    event,
    key,
    carried,
    all.toSorted((a, b) => a.at - b.at),
    0,
  )
}

async function fitted(
  event: H3Event,
  key: WatchKey,
  carried: string[],
  ordered: Act[],
  dropped: number,
): Promise<string> {
  const past = dropped - carried.length
  const since = past > 0 ? ordered[Math.min(past, ordered.length) - 1]!.at + 1 : key.since
  const s = [...new Set([...carried.slice(dropped), ...ordered.filter((act) => act.at >= since).map((act) => act.tag)])]
  const url = await watchUrl(event, { ...key, since, s })
  const over = new URL(url).searchParams.get("key")!.length - KEY_BUDGET
  return over > 0 && s.length ? fitted(event, key, carried, ordered, dropped + Math.ceil(over / 8)) : url
}

const aliasOf = (drop: DropRow, event: H3Event) =>
  drop.kind === "link" ? linkedDropId(drop.siteUrl ?? "", event.url.origin) : null

export async function latestWatchable(event: H3Event, who: Identity) {
  const candidates = await listDrops(who, event, { kinds: DROP_KINDS.filter((kind) => kind !== "folder") })
  const rows = await findDrops(
    candidates.map((candidate) => candidate.id),
    event,
  )
  return candidates.find((candidate) => live(rows.get(candidate.id), who.userId))
}

export async function ownWatch(
  event: H3Event,
  drop: Pick<DropRow, "id" | "ownerId" | "kind">,
  who: Identity,
  since: number,
) {
  if (who.actorKind !== "agent" || who.userId !== drop.ownerId) return undefined
  const what = drop.kind === "folder" ? { folder: drop.id } : { drops: [drop.id] }
  const url = await mintWatch(event, who, what, since).catch((error) => {
    if (HTTPError.isError(error) && error.status === 404) return undefined
    throw error
  })
  return url && { url, how: WATCH_POLL }
}

export const watchLine = (watch: { url: string; how: string }) => `Watch URL: ${watch.url}\n${watch.how}`

export const watchKey = (event: H3Event, key: string) => unseal(event, "watch", Key, key)

const live = (drop: DropRow | undefined, owner: string): drop is DropRow =>
  Boolean(
    drop &&
    drop.ownerId === owner &&
    !drop.trashedAt &&
    !drop.expired &&
    !drop.quarantinedAt &&
    !drop.ancestors?.some((above) => above.quarantinedAt),
  )

const childrenOf = (parent: DropRow, whose: SQL) =>
  db
    .select({ id: dropsTable.id, kind: dropsTable.kind, siteUrl: dropsTable.siteUrl })
    .from(dropsTable)
    .where(and(eq(dropsTable.parentId, parent.id), whose, ne(dropsTable.kind, "folder"), unhidden))
    .orderBy(desc(dropsTable.updatedAt))
    .limit(500)

const unhidden = and(isNull(dropsTable.trashedAt), isNull(dropsTable.quarantinedAt))
const listOf = (ids: string[]) => sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`

const after = (prefix: string) =>
  sql`WHEN substr(${dropsTable.siteUrl}, 1, ${prefix.length}) = ${prefix} THEN substr(${dropsTable.siteUrl}, ${prefix.length + 1})`

const upTo = (text: SQLWrapper, mark: "/" | "?" | "#") =>
  sql`iif(instr(${text}, '${sql.raw(mark)}') > 0, instr(${text}, '${sql.raw(mark)}'), length(${text}) + 1)`

function teammateLinks(parent: DropRow, owner: string, origin: string) {
  const raw = db
    .select({
      updatedAt: dropsTable.updatedAt,
      rest: sql<string>`CASE ${after(`${origin}/d/`)} ${after(`${origin}/drops/`)} END`.as("rest"),
    })
    .from(dropsTable)
    .where(
      and(eq(dropsTable.parentId, parent.id), ne(dropsTable.ownerId, owner), eq(dropsTable.kind, "link"), unhidden),
    )
    .as("raw")
  const paths = db
    .select({
      updatedAt: raw.updatedAt,
      path: sql<string>`substr(${raw.rest}, 1, min(${upTo(raw.rest, "?")}, ${upTo(raw.rest, "#")}) - 1)`.as("path"),
    })
    .from(raw)
    .as("paths")
  const links = db
    .select({
      updatedAt: paths.updatedAt,
      id: sql<string>`substr(${paths.path}, 1, ${upTo(paths.path, "/")} - 1)`.as("id"),
      tail: sql<string>`substr(${paths.path}, ${upTo(paths.path, "/")})`.as("tail"),
    })
    .from(paths)
    .as("links")
  const parsed = sql`${links.id} <> '' AND ${links.id} NOT GLOB '*[^A-Za-z0-9_-]*' AND (${links.tail} = '' OR (substr(${links.tail}, 1, 1) = '/' AND instr(substr(${links.tail}, 2, max(length(${links.tail}) - 2, 0)), '/') = 0))`
  return db
    .select({ id: dropsTable.id })
    .from(links)
    .innerJoin(dropsTable, and(eq(dropsTable.id, links.id), eq(dropsTable.ownerId, owner), unhidden))
    .where(parsed)
    .orderBy(desc(links.updatedAt))
    .limit(500)
}

export async function watchedDrops(event: H3Event, key: WatchKey) {
  const folder = key.f ? await findDrop(key.f, event) : undefined
  const inside = live(folder ?? undefined, key.u) && folder!.kind === "folder" ? folder! : undefined
  const [children, linked] = inside
    ? await Promise.all([
        childrenOf(inside, eq(dropsTable.ownerId, key.u)),
        inside.teamFolder ? teammateLinks(inside, key.u, event.url.origin) : [],
      ])
    : [[], []]
  const ids = [
    ...key.d,
    ...(inside ? [inside.id] : []),
    ...children.flatMap((child) => {
      const alias = child.kind === "link" ? linkedDropId(child.siteUrl ?? "", event.url.origin) : null
      return alias ? [child.id, alias] : [child.id]
    }),
    ...linked.map((row) => row.id),
  ]
  const unique = [...new Set(ids)]
  const rows = await findDrops(unique, event)
  const drops = unique.map((id) => rows.get(id)).filter((drop) => live(drop, key.u))
  return drops.length ? drops : null
}

interface Act {
  drop: string
  tag: string
  at: number
  comment?: number
  approval?: number
  decision?: true
}

async function tagOf(id: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)))
  return btoa(String.fromCodePoint(...digest.subarray(0, 6)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
}

export async function ownerActs(drops: DropRow[], key: WatchKey) {
  const ids = listOf(drops.map((drop) => drop.id))
  const owner = key.u
  const [comments, approvals, picks] = await Promise.all([
    key.e.includes("comment") ? ownerCommentsSince(drops, owner, key.since) : [],
    key.e.includes("approval")
      ? db
          .select({ drop: dropApprovals.dropId, version: dropApprovals.version, at: dropApprovals.at })
          .from(dropApprovals)
          .where(
            and(inArray(dropApprovals.dropId, ids), eq(dropApprovals.userId, owner), gte(dropApprovals.at, key.since)),
          )
      : [],
    key.e.includes("decision")
      ? db
          .select({
            drop: dropPicks.dropId,
            question: dropPicks.questionId,
            choices: dropPicks.choices,
            text: dropPicks.text,
            at: dropPicks.at,
          })
          .from(dropPicks)
          .where(and(inArray(dropPicks.dropId, ids), eq(dropPicks.userId, owner), gte(dropPicks.at, key.since)))
      : [],
  ])
  const all: Act[] = await Promise.all([
    ...comments.map(async (row) => ({
      drop: row.drop,
      tag: await tagOf(`c:${row.drop}:${row.message}`),
      at: row.at,
      comment: row.n,
    })),
    ...approvals.map(async (row) => ({
      drop: row.drop,
      tag: await tagOf(`a:${row.drop}:${row.version}:${row.at}`),
      at: row.at,
      approval: row.version,
    })),
    ...picks.map(async (row) => ({
      drop: row.drop,
      tag: await tagOf(`p:${row.drop}:${row.question}:${row.at}:${JSON.stringify([row.choices, row.text])}`),
      at: row.at,
      decision: true as const,
    })),
  ])
  const seen = new Set(key.s)
  return { all, fresh: all.filter((act) => !seen.has(act.tag)) }
}

export function describeActs(drops: DropRow[], acts: Act[]) {
  return drops.flatMap((drop) => {
    const mine = acts.filter((act) => act.drop === drop.id)
    const commented = [...new Set(mine.flatMap((act) => act.comment ?? []))].sort((a, b) => a - b)
    const approval = mine.findLast((act) => act.approval !== undefined)?.approval
    const parts = [
      commented.length ? `commented (${commented.map((n) => `#${n}`).join(", ")})` : "",
      approval !== undefined ? `approved version ${approval}` : "",
      mine.some((act) => act.decision) ? "answered a decision" : "",
    ].filter(Boolean)
    if (!parts.length) return []
    const last = parts.pop()
    return [`Owner ${parts.length ? `${parts.join(", ")} and ${last}` : last}. Call read_drop ${drop.id}.`]
  })
}
