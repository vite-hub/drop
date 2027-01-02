import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm"
import * as v from "valibot"
import { type H3Event, HTTPError } from "vite-hub/server"
import { commentsSchema } from "vite-hub/comments/database"
import { blob } from "vite-hub/blob"
import { chunkParameters, db } from "vite-hub/database"
import type {
  DropApproval,
  DropAttachment,
  DropCrumb,
  DiffDetail,
  DropDetail,
  DropQuiz,
  DropGalleryItem,
  DropKind,
  DropLabel,
  DropPick,
  DropSummary,
  DropTree,
  DropVersion,
  FolderReview,
} from "#shared/types"
import { TREE_ROWS } from "#shared/types"
import { isPublic } from "#shared/share"
import { MAX_FILE_BYTES } from "#shared/quotas"
import { DAY_MS } from "#shared/expiry"
import { MAX_DEPTH } from "#shared/nodes"
import { linkedDropId, slugify } from "#shared/links"
import { isTextFile } from "#shared/project-bundle"
import { splitFrontmatter } from "#shared/frontmatter"
import { folderOrder, reviewedInFolder } from "#shared/folder-order"
import { hasPullRequest } from "#shared/resources"
import { shareReviewFor } from "../trust"
import { LIVE_EDITING, unpublishedEdits } from "../live-drafts"
import { expiryPolicy, inTrash } from "../expiry"
import {
  ancestorsOf,
  foldersUnder,
  isAttachment,
  itemCounts,
  listedNode,
  resolveNode,
  rootOf,
  walkUp,
  withAncestors,
} from "../nodes"
import { modeFor, shareNow, sharePolicy } from "../share"
import { searchDrops, searchTerms } from "../search"
import { resourcesOf } from "../resources"
import { labelsOf } from "../labels"
import { decisionsOf, picksOf } from "../decisions"
import { answerable, quizBlocks, quizOf } from "../answers"
import { placeQuestions } from "../doc-questions"
import { viewsOf } from "../views"
import { unseenOn } from "../seen"
import {
  dropApprovals,
  dropFiles,
  dropPickMessages,
  dropPins,
  drops,
  dropVersions,
  dropVisits,
  user,
} from "../../databases/default/index"
import type { Identity } from "../identity"
import { logDrop, logError } from "../logs"
import type { DropRow } from "./types"
import { liveRevision, liveRoom } from "./revision"
import { noteDomain, permissions, toCrumb, toSummary } from "./access"
const TEXT_KINDS = new Set(["markdown", "html"])
const READ_METHODS = new Set(["GET", "HEAD"])

declare module "h3" {
  interface H3EventContext {
    dropLookups?: Map<string, Promise<DropRow | null>>
  }
}

function lookupCache(event: H3Event | undefined): Map<string, Promise<DropRow | null>> | undefined {
  if (!event || !READ_METHODS.has(event.req.method)) return undefined
  const scope = event.context.dropPage ?? event
  if (!READ_METHODS.has(scope.req.method)) return undefined
  return (scope.context.dropLookups ??= new Map<string, Promise<DropRow | null>>())
}

function memoizeLookup(
  event: H3Event | undefined,
  key: string,
  load: () => Promise<DropRow | null>,
): Promise<DropRow | null> {
  const cache = lookupCache(event)
  if (!cache) return load()
  const existing = cache.get(key)
  if (existing) {
    return existing.then((found) => {
      if (found) logDrop(event, found)
      return found
    })
  }
  const pending = load().catch((error: unknown) => {
    if (cache.get(key) === pending) cache.delete(key)
    throw error
  })
  cache.set(key, pending)
  return pending
}

type Found = {
  drop: typeof drops.$inferSelect
  owner: typeof user.$inferSelect | null
}

const indexFound = (rows: Found[]) => new Map(rows.map(({ drop }) => [drop.id, drop]))

function resolveFound(row: Found, byId: Map<string, DropRow>, event?: H3Event) {
  const ancestors = row.drop.parentId ? walkUp([row.drop], byId).get(row.drop.id)! : []
  return currentReview(
    {
      ...resolveNode(row.drop, ancestors, expiryPolicy(event).days),
      ownerBanned: !row.owner || Boolean(row.owner.banned),
      ...(row.owner ? { ownerProfile: { name: row.owner.name, image: row.owner.image } } : {}),
    },
    row.owner,
    event,
  )
}

type ChatLookup = { since: number; userId: string }

async function findOne(hit: SQL, event?: H3Event, chat?: ChatLookup): Promise<DropRow | null> {
  const matched = sql<number>`${drops.id} = (${hit})`.mapWith(Number)
  const threads = commentsSchema.vitehubCommentThreads
  const rows = await db
    .select({
      drop: drops,
      owner: user,
      hit: matched,
      ...(chat
        ? {
            probeComments:
              sql`case when ${matched} and ${drops.ownerId} = ${chat.userId} then exists (select 1 from ${threads}
          where ${threads.subjectKind} = case when ${drops.kind} = 'site' then 'site' else 'drop' end
          and ${threads.subjectId} = ${drops.id} limit 1 offset 3999)
          and not exists (select 1 from json_each(${drops.decisions}) q cross join ${dropPickMessages}
            where ${dropPickMessages.dropId} = ${drops.id}
            and ${dropPickMessages.questionId} = json_extract(q.value, '$.id')
            and ${dropPickMessages.at} > ${chat.since}) else 0 end`.mapWith(Boolean),
          }
        : {}),
    })
    .from(drops)
    .leftJoin(user, eq(user.id, drops.ownerId))
    .where(inArray(drops.id, withAncestors(hit)))
  const row = rows.find((item) => item.hit)
  if (!row) return null
  const found = await resolveFound(row, indexFound(rows), event)

  logDrop(event, found)
  return row.probeComments ? { ...found, probeComments: true } : found
}

export async function findDrops(ids: string[], event?: H3Event): Promise<Map<string, DropRow>> {
  if (!ids.length) return new Map()
  const rows = await db
    .select({ drop: drops, owner: user })
    .from(drops)
    .leftJoin(user, eq(user.id, drops.ownerId))
    .where(inArray(drops.id, withAncestors(sql`SELECT value FROM json_each(${JSON.stringify(ids)})`)))
  const byId = indexFound(rows)
  const wanted = new Set(ids)
  const found = await Promise.all(
    rows.filter((item) => wanted.has(item.drop.id)).map((item) => resolveFound(item, byId, event)),
  )
  const cache = lookupCache(event)
  if (cache) {
    for (const row of found) {
      const key = `${row.id}@`
      if (!cache.has(key)) cache.set(key, Promise.resolve(row))
    }
  }
  return new Map(found.map((row) => [row.id, row]))
}

export async function currentReview(drop: DropRow, owner: typeof user.$inferSelect | null, event?: H3Event) {
  if (event && drop.shareReview && (await shareReviewFor(drop.ownerId, event, owner)) === null) drop.shareReview = null
  return drop
}

async function resolveRows(rows: (typeof drops.$inferSelect)[], days: number) {
  const ancestors = await ancestorsOf(rows)
  return rows.map((row) => resolveNode(row, ancestors.get(row.id) ?? [], days))
}

type AppPaths = boolean | "pages"

const appListing = (ownerId: string | undefined, appPaths?: AppPaths) => ({
  ownerId: appPaths === false ? undefined : ownerId,
  pagesOnly: appPaths === "pages",
})

async function listedFiles(ids: string[], pagesOnly: boolean) {
  const { dropId, path } = dropFiles
  if (pagesOnly) {
    const rows = await db
      .select({
        dropId,
        fileCount: count(),
        pages: sql<string>`json_group_array(${path}) FILTER (WHERE ${path} GLOB '*.html')`,
      })
      .from(dropFiles)
      .where(inArray(dropId, ids))
      .groupBy(dropId)
    return rows.map(
      ({ dropId: id, fileCount, pages }) =>
        [id, { fileCount, paths: v.parse(v.array(v.string()), JSON.parse(pages)).sort() }] as const,
    )
  }
  const rows = await db.select({ dropId, path }).from(dropFiles).where(inArray(dropId, ids))
  return [...Map.groupBy(rows, (file) => file.dropId)].map(
    ([id, files]) => [id, { paths: files.map((file) => file.path).sort() }] as const,
  )
}

async function summarize(
  rows: DropRow[],
  days: number,
  options: {
    ownerId?: string
    pagesOnly?: boolean
    path?: boolean
    below?: string
    snippets?: Map<string, string | undefined>
    folderIds?: SQL
  } = {},
) {
  const apps = [
    ...new Set(
      rows.flatMap((row) => (row.kind === "app" && !row.server && row.ownerId === options.ownerId ? [row.id] : [])),
    ),
  ]
  const [files, counts, labels] = await Promise.all([
    Promise.all(chunkParameters(apps).map((chunk) => listedFiles(chunk, Boolean(options.pagesOnly)))),
    itemCounts(
      rows.some((row) => row.kind === "folder") && options.folderIds
        ? options.folderIds
        : rows.flatMap((row) => (row.kind === "folder" ? [row.id] : [])),
    ),
    labelsOf(rows),
  ])
  const byApp = new Map<string, Pick<DropSummary, "paths" | "fileCount">>(files.flat())
  const pathOf = (row: DropRow) => {
    const above = row.ancestors ?? []
    const stop = options.below ? above.findIndex((node) => node.id === options.below) : -1
    return (stop === -1 ? above : above.slice(0, stop)).map(toCrumb).reverse()
  }
  return Promise.all(
    rows.map(async (row) => ({
      ...toSummary(row, undefined, days),
      ...(row.kind === "app" && !row.server ? (byApp.get(row.id) ?? { paths: [] }) : {}),
      ...(await noteDomain(row)),
      ...(labels.has(row.id) ? { label: labels.get(row.id)! } : {}),
      ...(row.kind === "folder" ? { items: counts.get(row.id) ?? 0 } : {}),
      ...(row.kind === "image" && row.blobKey ? { thumbnail: `/f/${row.blobKey}` } : {}),
      ...(options.path ? { path: pathOf(row) } : {}),
      ...(options.snippets?.get(row.id) ? { snippet: options.snippets.get(row.id) } : {}),
    })),
  )
}

type Moment = typeof drops.updatedAt | typeof drops.placedAt
const newest = (where: SQL | undefined, limit: number, by: Moment = drops.updatedAt) =>
  db.select().from(drops).where(where).orderBy(desc(by)).limit(limit)

async function dropsMatching(
  where: SQL | undefined,
  terms: ReturnType<typeof searchTerms>,
  limit: number,
  by?: Moment,
) {
  if (!terms.words.length) return { rows: await newest(where, limit, by), snippets: undefined }
  const found = await searchDrops(where, terms, limit)
  return { rows: found.map((item) => item.drop), snippets: new Map(found.map((item) => [item.drop.id, item.snippet])) }
}

export function findDrop(id: string, event?: H3Event) {
  return memoizeLookup(event, `${id}@`, () => findOne(sql`${id}`, event))
}

export async function findDropByRef(ref: string, event?: H3Event, chat?: ChatLookup) {
  const link = ref.trim().match(/\/d\/([^/?#]+)[^?#]*(?:\?(?:[^#]*&)?v=(\d+))?/)
  const id = link?.[1] ?? ref.trim()
  if (link?.[2]) return findDropAt(id, Number(link[2]), event)
  return chat ? findOne(sql`${id}`, event, chat) : findDrop(id, event)
}

export function findDropAt(id: string, version?: number, event?: H3Event) {
  if (!version) return findDrop(id, event)
  return memoizeLookup(event, `${id}@${version}`, async () => {
    const [row, older] = await Promise.all([
      findDrop(id, event),
      db
        .select()
        .from(dropVersions)
        .where(and(eq(dropVersions.dropId, id), eq(dropVersions.version, version)))
        .limit(1),
    ])
    if (!row || version === row.version) return row
    return older[0] ? atVersion(row, older[0]) : null
  })
}

export async function findPinnedVersions(pins: { row: DropRow; version?: number }[]) {
  const pairs = pins.flatMap(({ row, version }) =>
    version !== undefined && version !== row.version ? [[row.id, version]] : [],
  )
  if (!pairs.length) return pins.map(({ row }) => row)
  const older = await db.select().from(dropVersions).where(sql`(${dropVersions.dropId}, ${dropVersions.version}) IN (
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(${JSON.stringify(pairs)})
    )`)
  const versions = new Map(older.map((item) => [`${item.dropId}@${item.version}`, item]))
  return pins.map(({ row, version }) => {
    if (version === undefined || version === row.version) return row
    const saved = versions.get(`${row.id}@${version}`)
    return saved && atVersion(row, saved)
  })
}

function atVersion(row: DropRow, older: typeof dropVersions.$inferSelect): DropRow {
  const { dropId: _, ...fields } = older
  return { ...row, ...fields, head: row.head ?? row.raw ?? row }
}

export async function findDropByBlob(key: string, event?: H3Event) {
  const found = await findOne(
    sql`coalesce((SELECT id FROM drops WHERE blob_key = ${key}), (SELECT drop_id FROM drop_versions WHERE blob_key = ${key}))`,
    event,
  )
  if (!found || found.blobKey === key) return found
  const [older] = await db.select().from(dropVersions).where(eq(dropVersions.blobKey, key)).limit(1)
  return older ? atVersion(found, older) : null
}

const ofKinds = (kinds?: DropKind[]) => (kinds?.length ? inArray(drops.kind, kinds) : undefined)

export async function listDrops(
  who: Identity,
  event?: H3Event,
  options: { appPaths?: AppPaths; trash?: boolean; query?: string; kinds?: DropKind[]; limit?: number } = {},
): Promise<DropSummary[]> {
  const { days } = expiryPolicy(event)
  const owned = eq(drops.ownerId, who.userId)
  if (options.trash) {
    const rows = await resolveRows(
      await db
        .select()
        .from(drops)
        .where(and(owned, inTrash(days))),
      days,
    )
    const trashedIds = new Set(rows.map((row) => row.id))
    const listed = rows.filter((row) => !row.ancestors?.some((ancestor) => trashedIds.has(ancestor.id)))
    const summaries = await summarize(listed, days, appListing(who.userId, options.appPaths))
    return summaries.sort((a, b) => b.trashedAt! - a.trashedAt!)
  }
  const terms = searchTerms(options.query)
  const deep = terms.words.length > 0 || Boolean(options.kinds?.length)
  const scope = deep
    ? and(listedNode, ofKinds(options.kinds))
    : and(isNull(drops.parentId), eq(drops.teamFolder, false))
  const found = await dropsMatching(and(owned, scope, not(inTrash(days))), terms, options.limit ?? 500)
  const rows = (await resolveRows(found.rows, days)).filter((row) => !row.expired)
  return summarize(rows, days, { ...appListing(who.userId, options.appPaths), path: deep, snippets: found.snippets })
}

export async function listTree(who: Identity, event?: H3Event, open?: string, appPaths?: AppPaths): Promise<DropTree> {
  const { days } = expiryPolicy(event)
  const roots = and(
    eq(drops.ownerId, who.userId),
    isNull(drops.parentId),
    eq(drops.teamFolder, false),
    not(inTrash(days)),
  )
  const [found, [summary], opened] = await db.batch([
    newest(roots, TREE_ROWS),
    db.select({ total: count() }).from(drops).where(roots),
    ...(open
      ? [
          db
            .select()
            .from(drops)
            .where(and(eq(drops.id, open), roots)),
        ]
      : []),
  ])
  if (opened?.[0] && !found.some((row) => row.id === open)) found.push(opened[0])
  const rows = await resolveRows(found, days)
  return { drops: await summarize(rows, days, appListing(who.userId, appPaths)), total: summary!.total }
}

export async function listFolder(
  folder: DropRow,
  event?: H3Event,
  options: { appPaths?: AppPaths; query?: string; kinds?: DropKind[]; who?: Identity | null; limit?: number } = {},
): Promise<DropSummary[]> {
  const { days } = expiryPolicy(event)
  const terms = searchTerms(options.query)
  const deep = terms.words.length > 0 || Boolean(options.kinds?.length)
  const inside = deep ? inArray(drops.parentId, foldersUnder(folder.id)) : eq(drops.parentId, folder.id)
  const owned = folder.teamFolder ? undefined : eq(drops.ownerId, folder.ownerId)
  const found = await dropsMatching(
    and(owned, inside, ofKinds(options.kinds), isNull(drops.trashedAt)),
    terms,
    Math.min(options.limit ?? 500, deep ? 200 : 500),
    deep ? undefined : drops.placedAt,
  )
  const above = [folder.raw ?? folder, ...(folder.ancestors ?? [])]
  const rows = deep ? await resolveRows(found.rows, days) : found.rows.map((row) => resolveNode(row, above, days))
  const listed = rows
    .filter((row) => folder.expired || !row.expired)
    .map((row) => ({ ...row, ownerBanned: folder.ownerBanned }))
  const summaries = await summarize(listed, days, {
    ...appListing(folder.teamFolder ? undefined : folder.ownerId, options.appPaths),
    path: deep,
    below: folder.id,
    snippets: found.snippets,
  })
  const linked = await linkedWhere(summaries, options.who ?? null, event, days)
  const located = deep ? linked : folderOrder(linked, folder.role ?? undefined)
  if (!folder.teamFolder) return located
  const ownerIds = [...new Set(listed.map((row) => row.ownerId).filter((id) => id !== options.who?.userId))]
  const owners = new Map<string, { name: string; image: string | null }>()
  for (const chunk of chunkParameters(ownerIds, { reserved: 10 }))
    for (const row of await db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(inArray(user.id, chunk)))
      owners.set(row.id, { name: row.name, image: row.image })
  const ownerOf = new Map(listed.map((row) => [row.id, row.ownerId]))
  return located.map((summary) => {
    const owner = owners.get(ownerOf.get(summary.id)!)
    return owner && !summary.teamFolder ? { ...summary, owner } : summary
  })
}

async function linkedWhere(
  summaries: DropSummary[],
  who: Identity | null,
  event: H3Event | undefined,
  days: number,
): Promise<DropSummary[]> {
  const origin = event?.url.origin
  const targets = new Map<string, string>()
  for (const summary of summaries) {
    const target = origin && summary.kind === "link" && summary.href ? linkedDropId(summary.href, origin) : null
    if (target) targets.set(summary.id, target)
  }
  const found = targets.size ? await findDrops([...new Set(targets.values())], event) : new Map<string, DropRow>()
  const readable = (summary: DropSummary) => {
    const target = found.get(targets.get(summary.id) ?? "")
    return target && !target.expired && !target.trashedAt && permissions(target, who).view ? target : undefined
  }
  const labels = await labelsOf([...new Set(summaries.flatMap((summary) => readable(summary) ?? []))])
  return summaries.map((summary) => {
    const target = readable(summary)
    const where = target ? linkedSourceFolder(target, who, days) : undefined
    const label = target ? labels.get(target.id) : undefined
    return {
      ...summary,
      ...(label ? { label } : {}),
      ...(where ? { where } : {}),
    }
  })
}

async function galleryOf(row: DropRow, who: Identity | null, days: number): Promise<DropGalleryItem[] | undefined> {
  const [parent, ...above] = row.ancestors ?? []
  if (row.kind !== "image" || parent?.kind !== "folder") return undefined
  const folder = { ...resolveNode(parent, above, days), ownerBanned: row.ownerBanned }
  if (!permissions(folder, who).view) return undefined
  const owned = folder.teamFolder ? undefined : eq(drops.ownerId, folder.ownerId)
  const images = (
    await newest(and(owned, eq(drops.parentId, parent.id), eq(drops.kind, "image"), isNull(drops.trashedAt)), 500)
  )
    .map((image) => resolveNode(image, [parent, ...above], days))
    .filter((image) => (folder.expired || !image.expired) && image.blobKey)
  if (images.length < 2 || !images.some((image) => image.id === row.id)) return undefined
  return images.map((image) => ({ ...toCrumb(image), thumbnail: `/f/${image.blobKey}` }))
}

const approvalColumns = { at: dropApprovals.at, version: dropApprovals.version, by: user.name }
const ownerLive = (ownerId: SQLWrapper | string) =>
  sql<number>`EXISTS (SELECT 1 FROM user u WHERE u.id = ${ownerId} AND coalesce(u.banned, 0) = 0)`.mapWith(Number)

type ApprovalRow = { at: number | null; version: number | null; by: string | null }

function toApproval(row: ApprovalRow | undefined, who: Identity | null): DropApproval | null {
  if (row?.at == null || row.version == null) return null
  return { at: row.at, version: row.version, ...(who && row.by ? { by: row.by } : {}) }
}

export async function approvalOf(dropId: string, who: Identity | null) {
  const [row] = await db
    .select(approvalColumns)
    .from(dropApprovals)
    .leftJoin(user, eq(user.id, dropApprovals.userId))
    .where(eq(dropApprovals.dropId, dropId))
  return toApproval(row, who)
}

export async function folderReviewOf(
  row: DropRow,
  who: Identity | null,
  days: number,
  from: { origin: string; in?: string },
  event?: H3Event,
): Promise<{ review?: FolderReview; approval: DropApproval | null }> {
  const through = from.in && from.in !== row.parentId ? await findDrop(from.in, event) : null
  const linked =
    through?.kind === "folder" && !through.trashedAt
      ? await reviewIn(
          row,
          through.raw ?? through,
          through.ancestors ?? [],
          who,
          days,
          from.origin,
          through.ownerBanned !== undefined ? !through.ownerBanned : undefined,
        )
      : undefined
  if (linked) return linked
  const [parent, ...above] = row.ancestors ?? []
  const own = parent?.kind === "folder" ? await reviewIn(row, parent, above, who, days, from.origin) : undefined
  return own ?? { approval: await approvalOf(row.id, who) }
}

type Raw = typeof drops.$inferSelect

const reviewDropColumns = {
  id: drops.id,
  ownerId: drops.ownerId,
  kind: drops.kind,
  title: drops.title,
  slug: drops.slug,
  followsTitle: drops.followsTitle,
  blobKey: drops.blobKey,
  share: drops.share,
  teamFolder: drops.teamFolder,
  teamId: drops.teamId,
  shareReview: drops.shareReview,
  quarantinedAt: drops.quarantinedAt,
  createdAt: drops.createdAt,
  updatedAt: drops.updatedAt,
  placedAt: drops.placedAt,
  lastAccessedAt: drops.lastAccessedAt,
  lifetime: drops.lifetime,
  keepReason: drops.keepReason,
  trashedAt: drops.trashedAt,
  trashReason: drops.trashReason,
  parentId: drops.parentId,
  draftImage: drops.draftImage,
  siteUrl: drops.siteUrl,
  resources: drops.resources,
  role: drops.role,
  labelKey: drops.labelKey,
  labelNumber: drops.labelNumber,
} as const

type ReviewDropProjection = { [K in keyof typeof reviewDropColumns]: Raw[K] }

function toReviewRaw(drop: ReviewDropProjection): Raw {
  return {
    ...drop,
    filename: "",
    contentType: null,
    size: 0,
    version: 1,
    publicUntil: null,
    actorKind: "browser",
    actorName: "",
    agent: null,
    sessionPublisherId: null,
    publisherId: null,
    publicationIntent: null,
    publicationActorKind: null,
    ownerFirstOpenedAt: null,
    ownerLastOpenedAt: null,
    note: null,
    parentVersion: null,
    publishToken: null,
    previewPulls: null,
    server: null,
    connectionApproval: null,
    decisions: null,
    decisionsRevisedAt: null,
    pageActions: null,
    agentProject: null,
  }
}

function reviewRows(where: SQL | undefined, checkOwnerLive: boolean) {
  return db
    .select({
      drop: reviewDropColumns,
      approval: approvalColumns,
      live: checkOwnerLive ? ownerLive(drops.ownerId) : sql<number>`1`.mapWith(Number),
    })
    .from(drops)
    .leftJoin(dropApprovals, eq(dropApprovals.dropId, drops.id))
    .leftJoin(user, eq(user.id, dropApprovals.userId))
    .where(and(where, isNull(drops.trashedAt)))
    .orderBy(desc(drops.placedAt))
    .limit(500)
}

async function reviewIn(
  row: DropRow,
  parent: Raw,
  above: Raw[],
  who: Identity | null,
  days: number,
  origin: string,
  knownFolderLive?: boolean,
): Promise<{ review: FolderReview; approval: DropApproval | null } | undefined> {
  const folder = resolveNode(parent, above, days)
  const can = permissions(folder, who)
  if (!can.view) return undefined
  const adds = Boolean(who) && (can.manage || folder.teamFolder)
  const owned = folder.teamFolder ? undefined : eq(drops.ownerId, folder.ownerId)
  const candidate = or(
    notInArray(drops.kind, ["folder", "link"]),
    and(
      eq(drops.kind, "link"),
      sql`(instr(${drops.siteUrl}, ${`${origin}/d/`}) = 1 OR instr(${drops.siteUrl}, ${`${origin}/drops/`}) = 1)`,
    ),
  )
  const folderOwnerLive =
    knownFolderLive !== undefined
      ? Promise.resolve(knownFolderLive)
      : parent.ownerId === row.ownerId && row.ownerBanned !== undefined
        ? Promise.resolve(!row.ownerBanned)
        : db
            .select({ id: user.id })
            .from(user)
            .where(and(eq(user.id, folder.ownerId), sql`coalesce(${user.banned}, 0) = 0`))
            .limit(1)
            .then((found) => found.length > 0)
  const [rows, folderLive] = await Promise.all([
    reviewRows(and(owned, eq(drops.parentId, parent.id), candidate), folder.teamFolder),
    folderOwnerLive,
  ])
  if (!folderLive || !rows.length) return undefined
  const inside = new Set(rows.map((item) => item.drop.id))
  const linkedAt = new Map<string, number>()
  for (const { drop, live } of rows) {
    const target = drop.kind === "link" && drop.siteUrl ? linkedDropId(drop.siteUrl, origin) : null
    if (!target || inside.has(target) || linkedAt.has(target)) continue
    const link = { ...resolveNode(toReviewRaw(drop), [parent, ...above], days), ownerBanned: !live }
    if (permissions(link, who).view) linkedAt.set(target, drop.placedAt)
  }
  const targets = (
    await Promise.all(
      chunkParameters([...linkedAt.keys()], { reserved: 10 }).map((ids) =>
        reviewRows(and(inArray(drops.id, ids), notInArray(drops.kind, ["folder", "link"])), true),
      ),
    )
  ).flat()
  const targetAncestors = targets.length
    ? await ancestorsOf(targets.map((item) => item.drop))
    : new Map<string, Raw[]>()
  const approvals = new Map([...rows, ...targets].map((item) => [item.drop.id, toApproval(item.approval, who)]))
  const nodes = [
    ...rows
      .filter((item) => item.drop.kind !== "link")
      .map((item) => ({ ...resolveNode(toReviewRaw(item.drop), [parent, ...above], days), ownerBanned: !item.live }))
      .filter((node) => folder.expired || !node.expired),
    ...targets
      .map((item) => ({
        ...resolveNode(toReviewRaw(item.drop), targetAncestors.get(item.drop.id) ?? [], days),
        ownerBanned: !item.live,
      }))
      .filter((node) => !node.expired && !isAttachment(node)),
  ].filter((node) => permissions(node, who).view)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const [labels, unseen] = await Promise.all([
    labelsOf(nodes),
    unseenOn(
      nodes.map((node) => node.id),
      who,
    ),
  ])
  const ordered = folderOrder(
    await Promise.all(
      nodes.map(async (node) => ({
        id: node.id,
        placedAt: linkedAt.get(node.id) ?? node.placedAt,
        ...(await noteDomain(node)),
      })),
    ),
    folder.role ?? undefined,
  )
  const at = ordered.findIndex((item) => item.id === row.id)
  if (at === -1) return undefined
  return {
    approval: approvals.get(row.id) ?? null,
    review: {
      folder: { id: folder.id, link: folder.id, slug: toCrumb(folder).slug, title: folder.title },
      at,
      ...(adds ? { adds: true as const } : {}),
      items: ordered.map((item) => {
        const node = byId.get(item.id)!
        const linked = linkedAt.has(item.id)
        const where = linked ? linkedSourceFolder(node, who, days) : undefined
        return {
          id: node.id,
          link: node.id,
          slug: node.slug ?? slugify(node.title),
          title: node.title,
          kind: node.kind,
          updatedAt: node.updatedAt,
          approved: Boolean(approvals.get(node.id)),
          ...(unseen.has(node.id) ? { unseen: unseen.get(node.id)! } : {}),
          ...(labels.has(node.id) ? { label: labels.get(node.id)! } : {}),
          ...(node.kind === "image" && node.blobKey ? { thumbnail: `/f/${node.blobKey}` } : {}),
          pr: hasPullRequest(resourcesOf(node)),
          ...(linked ? { linked: true as const } : {}),
          ...(where ? { where } : {}),
        }
      }),
    },
  }
}

export interface ChildReview {
  approval?: DropApproval
  picks?: DropPick[]
  linked?: { id: string; title: string; kind: DropKind; version: number }
  asking?: string
  open?: number
}

export async function childReviews(
  folder: DropRow,
  children: DropSummary[],
  who: Identity,
  origin: string,
  event?: H3Event,
): Promise<Map<string, ChildReview>> {
  const candidates = children.filter(
    (child) =>
      reviewedInFolder(child.kind) || (child.kind === "link" && child.href && linkedDropId(child.href, origin)),
  )
  const { days } = expiryPolicy(event)
  const above = [folder.raw ?? folder, ...(folder.ancestors ?? [])]
  const visible = new Set<string>()
  const asks = new Map<string, { id: string; question: string }[]>()
  const sourceBatches = await Promise.all(
    chunkParameters(
      candidates.map((child) => child.id),
      { reserved: 10 },
    ).map((ids) =>
      db
        .select({ drop: drops, live: ownerLive(drops.ownerId) })
        .from(drops)
        .where(and(eq(drops.parentId, folder.id), isNull(drops.trashedAt), inArray(drops.id, ids))),
    ),
  )
  for (const sources of sourceBatches) {
    for (const { drop, live } of sources) {
      const source = { ...resolveNode(drop, above, days), ownerBanned: !live }
      if (!permissions(source, who).view) continue
      visible.add(drop.id)
      if (drop.decisions?.length)
        asks.set(
          drop.id,
          drop.decisions.map(({ id, question }) => ({ id, question })),
        )
    }
  }
  const readable = candidates.filter((child) => visible.has(child.id))
  const links = new Map<string, string>()
  for (const child of readable) {
    const target = child.kind === "link" && child.href ? linkedDropId(child.href, origin) : null
    if (target) links.set(child.id, target)
  }
  const found = await findDrops([...new Set(links.values())], event)
  const targets = new Map(
    [...found.values()].flatMap((drop) =>
      !drop.expired && reviewedInFolder(drop.kind) && permissions(drop, who).view ? [[drop.id, drop]] : [],
    ),
  )
  for (const target of targets.values())
    if (target.decisions?.length)
      asks.set(
        target.id,
        target.decisions.map(({ id, question }) => ({ id, question })),
      )
  const ids = [
    ...new Set([
      ...readable.filter((child) => reviewedInFolder(child.kind)).map((child) => child.id),
      ...targets.keys(),
    ]),
  ]
  const [approvalBatches, picks] = await Promise.all([
    Promise.all(
      chunkParameters(ids, { reserved: 10 }).map((chunk) =>
        db
          .select({ dropId: dropApprovals.dropId, ...approvalColumns })
          .from(dropApprovals)
          .leftJoin(user, eq(user.id, dropApprovals.userId))
          .where(inArray(dropApprovals.dropId, chunk)),
      ),
    ),
    picksOf(ids, who),
  ])
  const approvals = new Map<string, DropApproval>()
  for (const batch of approvalBatches)
    for (const row of batch) {
      const approval = toApproval(row, who)
      if (approval) approvals.set(row.dropId, approval)
    }
  const reviews = new Map<string, ChildReview>()
  for (const child of readable) {
    const target = targets.get(links.get(child.id) ?? "")
    const approval = approvals.get(target?.id ?? child.id)
    const picked = picks.get(target?.id ?? child.id)
    const open = (asks.get(target?.id ?? child.id) ?? []).filter(({ id }) => !picked?.some((pick) => pick.id === id))
    if (!target && !approval && !picked && !open.length) continue
    reviews.set(child.id, {
      ...(approval ? { approval } : {}),
      ...(picked ? { picks: picked } : {}),
      ...(open.length ? { asking: open[0]!.question, open: open.length } : {}),
      ...(target ? { linked: { id: target.id, title: target.title, kind: target.kind, version: target.version } } : {}),
    })
  }
  return reviews
}

export async function setApproval(drop: DropRow, who: Identity, approved: boolean): Promise<DropApproval | null> {
  if (!approved) {
    await db.delete(dropApprovals).where(eq(dropApprovals.dropId, drop.id))
    return null
  }
  const values = { dropId: drop.id, userId: who.userId, version: drop.version, at: Date.now() }
  const [saved] = await db
    .insert(dropApprovals)
    .select((qb) =>
      qb
        .select({
          dropId: drops.id,
          userId: sql<string>`${values.userId}`.as("user_id"),
          version: drops.version,
          at: sql<number>`${values.at}`.as("at"),
        })
        .from(drops)
        .where(
          and(
            eq(drops.id, drop.id),
            eq(drops.version, drop.version),
            drop.blobKey === null ? isNull(drops.blobKey) : eq(drops.blobKey, drop.blobKey),
          ),
        ),
    )
    .onConflictDoUpdate({
      target: dropApprovals.dropId,
      set: { userId: values.userId, version: values.version, at: values.at },
    })
    .returning({ id: dropApprovals.dropId })
  if (!saved)
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before approving." })
  return { at: values.at, version: values.version, by: who.name }
}

export async function listFolders(who: Identity, event?: H3Event): Promise<DropSummary[]> {
  const { days } = expiryPolicy(event)
  const mine = and(eq(drops.ownerId, who.userId), eq(drops.teamFolder, false))
  const hasTeams = sharePolicy(event).mode === "team" || Object.keys(who.teams ?? {}).length > 0
  const rows = await resolveRows(
    await db
      .select()
      .from(drops)
      .where(and(eq(drops.kind, "folder"), hasTeams ? or(mine, teamFolderSql(`"drops"`, who, event)) : mine))
      .orderBy(desc(drops.updatedAt), sql`"drops".rowid`)
      .limit(500),
    days,
  )
  return summarize(
    rows.filter((row) => !row.expired && !row.quarantinedAt),
    days,
    { path: true },
  )
}

function teamFolderSql(node: string, who: Identity, event?: H3Event) {
  const at = sql.raw(node)
  if (sharePolicy(event).mode === "team") return sql`(${at}.team_folder = 1)`
  const teams = Object.keys(who.teams ?? {})
  if (!teams.length) return sql`0`
  return sql`(${at}.team_folder = 1 AND ${at}.team_id IN (SELECT value FROM json_each(${JSON.stringify(teams)})))`
}

function reachableSql(node: string, who: Identity, event?: H3Event) {
  const at = sql.raw(node)
  if (sharePolicy(event).mode === "team") return sql`(${at}.share != 'private')`
  return sql`(${at}.share IN ('public', 'public_comment', 'public_edit') AND ${at}.share_review IS NULL
    AND EXISTS (SELECT 1 FROM drop_visits v WHERE v.user_id = ${who.userId} AND v.drop_id = ${at}.id))`
}

function nearSql(who: Identity, teamFolders: SQL | undefined) {
  const opened = sql`SELECT ${dropVisits.dropId} AS id FROM ${dropVisits} WHERE ${dropVisits.userId} = ${who.userId}`
  if (!Object.keys(who.teams ?? {}).length) return sql`(${opened}) "near"`
  return sql`(${opened} UNION SELECT ${drops.id} FROM ${drops} INDEXED BY drops_root_team_idx WHERE ${teamFolders}) "near"`
}

export async function listSharedWithMe(who: Identity, event?: H3Event): Promise<DropSummary[]> {
  const now = Date.now()
  const others = and(ne(drops.ownerId, who.userId), reachableSql(`"drops"`, who, event))
  const teamFolders = and(teamFolderSql(`"drops"`, who, event), isNull(drops.parentId))
  const shown = and(
    or(others, teamFolders),
    listedNode,
    isNull(drops.trashedAt),
    isNull(drops.quarantinedAt),
    sql`coalesce(${user.banned}, 0) = 0`,
  )
  const columns = { drop: drops, ownerName: user.name, ownerImage: user.image }
  const rows =
    sharePolicy(event).mode === "team"
      ? await db
          .select(columns)
          .from(drops)
          .innerJoin(user, eq(user.id, drops.ownerId))
          .where(shown)
          .orderBy(desc(drops.updatedAt))
          .limit(200)
      : await db
          .select(columns)
          .from(nearSql(who, teamFolders))
          .crossJoin(drops)
          .innerJoin(user, eq(user.id, drops.ownerId))
          .where(and(sql`"drops"."id" = "near"."id"`, shown))
          .orderBy(desc(drops.updatedAt), sql`"drops".rowid`)
          .limit(200)
  const { days } = expiryPolicy(event)
  const ancestors = await ancestorsOf(rows.map((row) => row.drop))
  const listed = new Set(rows.map((row) => row.drop.id))
  const owners = new Map(rows.map((row) => [row.drop.id, { name: row.ownerName, image: row.ownerImage }]))
  const nodes = rows
    .map((row) => resolveNode(row.drop, ancestors.get(row.drop.id) ?? [], days, now))
    .filter(
      (node) =>
        !node.expired &&
        !node.quarantinedAt &&
        permissions(node, who).view &&
        !node.ancestors!.some(
          (above) => listed.has(above.id) || (modeFor(node, event) === "team" && shareNow(above, "team") !== "private"),
        ),
    )
    .sort((a, b) => Number(b.teamFolder) - Number(a.teamFolder))
  return (await summarize(nodes, days, {})).map((summary) => ({
    ...summary,
    ...(summary.teamFolder ? {} : { owner: owners.get(summary.id)! }),
  }))
}

export async function listPinned(who: Identity, event?: H3Event, appPaths?: AppPaths): Promise<DropSummary[]> {
  const pinnedIds = sql`SELECT ${dropPins.dropId} FROM ${dropPins} WHERE ${dropPins.userId} = ${who.userId}`
  const rows = await db
    .select({ drop: drops, owner: user })
    .from(dropPins)
    .innerJoin(drops, eq(drops.id, dropPins.dropId))
    .innerJoin(user, eq(user.id, drops.ownerId))
    .where(and(eq(dropPins.userId, who.userId), isNull(drops.trashedAt)))
    .orderBy(desc(dropPins.at), desc(dropPins.dropId))
  const { days } = expiryPolicy(event)
  const owners = new Map(rows.map(({ drop, owner }) => [drop.id, owner]))
  const dropsToResolve = rows.map((row) => row.drop)
  const ancestorRows = dropsToResolve.some((drop) => drop.parentId)
    ? await db
        .select()
        .from(drops)
        .where(inArray(drops.id, withAncestors(pinnedIds)))
    : []
  const ancestors = walkUp(dropsToResolve, new Map(ancestorRows.map((drop) => [drop.id, drop])))
  const resolved = dropsToResolve.map((drop) => resolveNode(drop, ancestors.get(drop.id) ?? [], days))
  const nodes = (
    await Promise.all(
      resolved.map((node) => {
        const owner = owners.get(node.id)!
        return currentReview({ ...node, ownerBanned: Boolean(owner.banned) }, owner, event)
      }),
    )
  ).filter((node) => canPinDrop(node, who))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return (await summarize(nodes, days, { ...appListing(who.userId, appPaths), folderIds: sql`(${pinnedIds})` })).map(
    (summary) => {
      const node = byId.get(summary.id)!
      const path = openableAncestors(node, who, days)
      return {
        ...summary,
        pinned: true,
        ...(path.length ? { path } : {}),
        ...(node.ownerId === who.userId || summary.teamFolder
          ? {}
          : { owner: { name: owners.get(node.id)!.name, image: owners.get(node.id)!.image } }),
      }
    },
  )
}

export const canPinDrop = (drop: DropRow, who: Identity) =>
  !drop.expired && !isAttachment(drop) && permissions(drop, who).view

async function isPinned(dropId: string, who: Identity) {
  const [row] = await db
    .select({ at: dropPins.at })
    .from(dropPins)
    .where(and(eq(dropPins.userId, who.userId), eq(dropPins.dropId, dropId)))
  return Boolean(row)
}

export async function setPinned(dropId: string, who: Identity, pinned: boolean) {
  if (pinned) await db.insert(dropPins).values({ userId: who.userId, dropId, at: Date.now() }).onConflictDoNothing()
  else await db.delete(dropPins).where(and(eq(dropPins.userId, who.userId), eq(dropPins.dropId, dropId)))
}

async function searchShared(
  who: Identity,
  terms: ReturnType<typeof searchTerms>,
  kinds: DropKind[],
  limit: number,
  event?: H3Event,
): Promise<DropSummary[]> {
  const team = sharePolicy(event).mode === "team"
  const reachable = (node: string) => reachableSql(node, who, event)
  const openFolders = sql`(
    WITH RECURSIVE open(id, depth) AS (
      SELECT d.id, 0 FROM drops d WHERE d.kind = 'folder' AND ((d.owner_id != ${who.userId} AND ${reachable("d")}) OR ${teamFolderSql("d", who, event)})
        AND d.trashed_at IS NULL AND d.quarantined_at IS NULL
      UNION ALL SELECT d.id, open.depth + 1 FROM drops d JOIN open ON d.parent_id = open.id WHERE d.kind = 'folder' AND open.depth < ${MAX_DEPTH}
    ) SELECT id FROM open
  )`
  const found = await searchDrops(
    and(
      ne(drops.ownerId, who.userId),
      listedNode,
      ofKinds(kinds),
      isNull(drops.trashedAt),
      isNull(drops.quarantinedAt),
      team ? undefined : isNull(drops.shareReview),
      or(reachable(`"drops"`), inArray(drops.parentId, openFolders)),
      sql`EXISTS (SELECT 1 FROM user u WHERE u.id = ${drops.ownerId} AND coalesce(u.banned, 0) = 0)`,
    ),
    terms,
    limit,
  )
  const { days } = expiryPolicy(event)
  const nodes = (
    await resolveRows(
      found.map((item) => item.drop),
      days,
    )
  ).filter((node) => !node.expired && !node.quarantinedAt && permissions(node, who).view)
  const ownerIds = [...new Set(nodes.map((node) => node.ownerId))]
  const owners = new Map<string, { name: string; image: string | null }>()
  for (const chunk of chunkParameters(ownerIds, { reserved: 10 }))
    for (const row of await db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(inArray(user.id, chunk)))
      owners.set(row.id, { name: row.name, image: row.image })
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const summaries = await summarize(nodes, days, {
    snippets: new Map(found.map((item) => [item.drop.id, item.snippet])),
  })
  return summaries.map((summary) => ({
    ...summary,
    path: openableAncestors(byId.get(summary.id)!, who, days),
    owner: owners.get(byId.get(summary.id)!.ownerId)!,
  }))
}

export async function searchEverything(
  who: Identity,
  query: string,
  event?: H3Event,
  options: { kinds?: DropKind[]; limit?: number } = {},
): Promise<DropSummary[]> {
  const { kinds = [], limit = 30 } = options
  const terms = searchTerms(query)
  if (!terms.words.length && !kinds.length) return []
  const [own, shared] = await Promise.all([
    listDrops(who, event, { query, kinds, limit }),
    searchShared(who, terms, kinds, limit, event),
  ])
  return [...own, ...shared]
}

export async function recordSharedVisit(drop: DropRow, who: Identity | null, event?: H3Event) {
  if (!who || who.actorKind !== "browser" || who.userId === drop.ownerId || !isPublic(drop.share) || isAttachment(drop))
    return
  const at = Date.now()
  try {
    await db
      .insert(dropVisits)
      .values({ userId: who.userId, dropId: drop.id, at })
      .onConflictDoUpdate({
        target: [dropVisits.userId, dropVisits.dropId],
        set: { at },
        setWhere: lte(dropVisits.at, at - DAY_MS),
      })
  } catch (error) {
    logError(event, error, { action: "drop-shared-visit" })
  }
}

export function storageFailure(error: unknown) {
  return new HTTPError({ status: 503, statusText: "File storage is temporarily unavailable.", cause: error })
}

async function readFile(key: string) {
  const [error, file] = await blob.get(key)
  if (error && error.code !== "BLOB_NOT_FOUND") throw storageFailure(error)
  if (!file) throw new HTTPError({ status: 404, statusText: "File content is missing." })
  return file
}

export const readText = async (key: string) => (await readFile(key)).text()

export const readBytes = async (key: string) => new Uint8Array(await (await readFile(key)).arrayBuffer())

export function liveEditable(row: DropRow, who: Identity | null) {
  return (
    LIVE_EDITING &&
    who?.actorKind === "browser" &&
    row.kind === "markdown" &&
    !row.head &&
    permissions(row, who, "live-draft").edit
  )
}

export async function versionsOf(row: DropRow, who: Identity | null = null): Promise<DropVersion[]> {
  const head = row.head ?? row.raw ?? row
  const older = await db
    .select({
      title: dropVersions.title,
      version: dropVersions.version,
      createdAt: dropVersions.createdAt,
      note: dropVersions.note,
      actorKind: dropVersions.actorKind,
      actorName: dropVersions.actorName,
      agent: dropVersions.agent,
      publisherId: dropVersions.publisherId,
    })
    .from(dropVersions)
    .where(eq(dropVersions.dropId, row.id))
    .orderBy(desc(dropVersions.version))
    .limit(99)
  const items = [head, ...older]
  const names = new Map<string, string>()
  if (who) names.set(who.userId, who.name)
  if (who && row.ownerProfile) names.set(row.ownerId, row.ownerProfile.name)
  const publisherOf = (item: (typeof items)[number]) =>
    item.actorKind === "agent" && (who || item.publisherId !== row.ownerId) ? item.publisherId : null
  const others = [
    ...new Set(
      items
        .map(publisherOf)
        .filter((id) => id !== null)
        .filter((id) => !names.has(id)),
    ),
  ]
  if (others.length) {
    const people = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, others))
    for (const person of people) names.set(person.id, person.name)
  }
  return items.map((item) => {
    const publisherId = publisherOf(item)
    const publisher = publisherId ? names.get(publisherId) : undefined
    const sessionPublisher = item === head ? (head.publisherId ?? head.sessionPublisherId) : item.publisherId
    return {
      title: item.title,
      version: item.version,
      createdAt: item.createdAt,
      note: item.note,
      actorName: item.actorName,
      agent: versionAgent(item.agent, who !== null && who.userId === sessionPublisher),
      ...(publisher && publisher !== item.actorName ? { publisher } : {}),
      current: item.version === row.version,
    }
  })
}

function versionAgent(agent: DropVersion["agent"], isPublisher: boolean): DropVersion["agent"] {
  if (isPublisher || !agent?.session) return agent
  const { session: _session, ...attribution } = agent
  return attribution
}

type AppText = "all" | "none" | "agent"
const AGENT_FILE_BYTES = 64 * 1024
const AGENT_FILES = 40

async function ownerProfileOf(id: string) {
  const [row] = await db.select({ name: user.name, image: user.image }).from(user).where(eq(user.id, id)).limit(1)
  return row ?? null
}

export interface DropDetailOptions {
  omitContent?: boolean
  omitExcerpt?: boolean
}

export async function dropDetail(
  row: DropRow,
  who: Identity | null,
  origin: string,
  event?: H3Event,
  appText: AppText = "all",
  inFolder?: string,
  options: DropDetailOptions = {},
): Promise<DropDetail> {
  const can = permissions(row, who)
  if (!can.view) throw new HTTPError({ status: 404, statusText: "Not found" })
  const { days } = expiryPolicy(event)
  const reviewable = reviewedInFolder(row.kind) && !isAttachment(row)
  const canEdit = liveEditable(row, who)
  const labelsPromise = labelsOf([row])
  const bodyPromise = bodyOf(
    row,
    who,
    origin,
    event,
    appText,
    options,
    labelsPromise.then((map) => map.get(row.id) ?? null),
  )
  const liveChecksPromise =
    canEdit && row.kind === "markdown"
      ? bodyPromise.then(async (resolvedBody) => {
          const markdownSource = resolvedBody.content ?? ""
          const [keeps, edits] = await Promise.all([
            import("../live-editor").then((liveEditor) => liveEditor.liveEditorKeeps(row.blobKey, markdownSource)),
            !row.publishToken
              ? unpublishedEdits(row, splitFrontmatter(markdownSource).body).then(
                  (value): { value: boolean; error?: unknown } => ({ value }),
                  (error: unknown): { value: boolean; error?: unknown } => ({ value: false, error }),
                )
              : Promise.resolve<{ value: boolean; error?: unknown }>({ value: false }),
          ])
          return { keeps, edits }
        })
      : Promise.resolve(null)
  const [
    versions,
    body,
    liveChecks,
    attachments,
    views,
    quiz,
    gallery,
    owner,
    pinned,
    review,
    labels,
    decisions,
    unseen,
    github,
  ] = await Promise.all([
    versionsOf(row, who),
    bodyPromise,
    liveChecksPromise,
    TEXT_KINDS.has(row.kind) ? attachmentsOf(row, origin) : undefined,
    can.manage && !isAttachment(row) ? viewsOf(row) : undefined,
    who && answerable(row, who) ? quizOf(row, who.userId, event) : undefined,
    galleryOf(row, who, days),
    who ? (row.ownerProfile ?? ownerProfileOf(row.ownerId)) : null,
    who && canPinDrop(row, who) ? isPinned(row.id, who) : false,
    reviewable ? folderReviewOf(row, who, days, { origin, in: inFolder }, event) : undefined,
    labelsPromise,
    row.head ? undefined : decisionsOf(row, who, appText === "agent" && row.version > 1),
    row.kind === "folder" || isAttachment(row) ? undefined : unseenOn([row.id], who, who?.actorKind === "browser"),
    isAttachment(row) ? undefined : import("../github-review").then((module) => module.githubReviewOf(row, who, event)),
  ])
  const resources = isAttachment(row) ? [] : resourcesOf(row)
  const detail: DropDetail = {
    ...toSummary(row, undefined, days),
    ...(await noteDomain(row)),
    ...(rootOf(row).teamFolder ? { lifetimeFixed: true } : {}),
    isOwner: can.manage,
    canTrash: can.trash,
    canComment: can.comment,
    ...(can.owner ? { mine: true } : {}),
    canEdit,
    versions,
    ancestors: openableAncestors(row, who, days),
    ...(row.kind === "image" && row.ancestors?.[0]?.kind === "site" ? { siteScreenshot: true } : {}),
    ...body,
  }
  if (options.omitContent && row.kind === "markdown") delete detail.content
  const revision = liveRevision(row)
  if (revision) detail.revision = revision
  if (liveChecks) {
    if (!liveChecks.keeps) {
      detail.canEdit = false
      detail.editNote = "Saving it from the live editor would change how parts of it read."
    } else if (row.publishToken) {
      detail.liveDocumentId = liveRoom(row.publishToken)
    } else if (liveChecks.edits.error !== undefined) {
      logError(event, liveChecks.edits.error, {
        action: "unpublished-edits-lookup",
        drop: { id: row.id, version: row.version },
      })
    } else if (liveChecks.edits.value) {
      detail.unpublishedEdits = true
    }
  }
  if (attachments) detail.attachments = attachments
  if (row.kind === "site" && row.siteUrl) detail.siteUrl = row.siteUrl
  if (views) detail.views = views
  if (resources.length) detail.resources = resources
  const asked = row.head ? row.decisions : decisions?.decisions
  if (row.kind === "markdown" && detail.html && asked?.length)
    detail.html = placeQuestions(detail.html, asked, !row.head)
  if (quiz) detail.quiz = detail.html ? onlyShown(quiz, detail.html) : quiz
  if (gallery) detail.gallery = gallery
  if (owner) detail.owner = owner
  if (pinned) detail.pinned = true
  const label = labels.get(row.id)
  if (label) detail.label = label
  if (decisions?.decisions) detail.decisions = decisions.decisions
  if (decisions?.decisions && row.decisionsRevisedAt) detail.decisionsRevisedAt = row.decisionsRevisedAt
  if (decisions?.previousDecisionAnswers.length) detail.previousDecisionAnswers = decisions.previousDecisionAnswers
  if (row.pageActions?.length && who?.role === "admin" && permissions(row, who).owner)
    detail.pageActions = row.pageActions
  if (review) detail.approval = review.approval
  if (review?.review) detail.folderReview = review.review
  if (github) detail.githubReview = github
  const own = unseen?.get(row.id)
  if (own) detail.unseen = own
  if (detail.children?.length) {
    const inside = await unseenOn(
      detail.children.filter((child) => child.kind !== "folder" && child.kind !== "link").map((child) => child.id),
      who,
    )
    detail.children = detail.children.map((child) => {
      const found = inside.get(child.id)
      return found ? { ...child, unseen: found } : child
    })
  }
  return detail
}

function onlyShown(quiz: DropQuiz, html: string): DropQuiz {
  const ids = Object.keys(quiz.answers)
  if (!ids.length) return quiz
  const shown = quizBlocks(html)
  if (ids.every((id) => shown.has(id))) return quiz
  return { ...quiz, answers: Object.fromEntries(Object.entries(quiz.answers).filter(([id]) => shown.has(id))) }
}

const rawFileUrl = (key: string, origin: string) => new URL(`/f/${key}?raw`, origin).href

export async function diffDetail(
  { kind, version, filename, size, blobKey }: DropRow,
  origin: string,
): Promise<DiffDetail> {
  const detail: DiffDetail = { kind, version, filename, size }
  if (blobKey && kind !== "app") {
    detail.url = rawFileUrl(blobKey, origin)
    if (TEXT_KINDS.has(kind)) detail.content = await readText(blobKey)
  }
  return detail
}

export async function embedDetail({ kind, title, filename, blobKey }: DropRow, origin: string) {
  const detail = { kind, title, filename }
  if (blobKey && kind === "html") return { ...detail, content: await readText(blobKey) }
  if (blobKey && (kind === "image" || kind === "file")) return { ...detail, url: rawFileUrl(blobKey, origin) }
  return detail
}

async function bodyOf(
  row: DropRow,
  who: Identity | null,
  origin: string,
  event: H3Event | undefined,
  appText: AppText,
  options: DropDetailOptions,
  labelPromise?: Promise<DropLabel | null>,
): Promise<Partial<DropDetail>> {
  const detail: Partial<DropDetail> = {}
  let cachedExcerpt: string | null | undefined
  if (row.kind === "folder") {
    detail.children = await listFolder(row, event, { who, appPaths: appText !== "agent" && !options.omitContent })
    detail.items = detail.children.length
  }
  if (row.kind === "app" && !row.server) {
    const files = await db.select().from(dropFiles).where(eq(dropFiles.dropId, row.id))
    if (appText !== "none") {
      const read = files
        .filter((file) => isTextFile(file.path) && (appText === "all" || file.size <= AGENT_FILE_BYTES))
        .slice(0, appText === "agent" ? AGENT_FILES : undefined)
      detail.files = Object.fromEntries(
        await Promise.all(read.map(async (file) => [file.path, await readText(file.blobKey)] as const)),
      )
    }
    detail.paths = files.map((file) => file.path).sort()
    detail.sizes = Object.fromEntries(files.map((file) => [file.path, file.size]))
  } else if (row.blobKey && row.kind !== "app") {
    if (row.kind === "markdown") {
      const { renderMarkdownCached, withDocProperties } = await import("../markdown-document")
      const [rendered, label] = await Promise.all([
        renderMarkdownCached(row.blobKey, () => readText(row.blobKey!), event),
        labelPromise,
      ])
      detail.content = rendered.source
      cachedExcerpt = rendered.excerpt
      const { absoluteFavicons } = await import("../favicons")
      const { withPullRequestStates } = await import("../pull-request-state")
      detail.html = await absoluteFavicons(
        await withPullRequestStates(
          await withDocProperties(rendered.html, {
            resources: isAttachment(row) ? [] : resourcesOf(row),
            updatedAt: row.createdAt,
            label,
          }),
          event,
        ),
        origin,
      )
    } else if (TEXT_KINDS.has(row.kind)) detail.content = await readText(row.blobKey)
    else if (row.kind === "file") {
      const sheets = await import("../spreadsheet")
      const extension = sheets.spreadsheetExtension(row.filename)
      const key = row.blobKey
      if (sheets.SPREADSHEET_EXTENSIONS.has(extension) && row.size <= MAX_FILE_BYTES)
        detail.html = await sheets.renderSpreadsheetCached(key, extension, () => readBytes(key), event)
    }
    detail.url =
      row.kind === "board"
        ? `${origin}/api/drops/${row.id}/board?raw&v=${row.version}`
        : rawFileUrl(row.blobKey, origin)
  }
  if (options.omitExcerpt) return detail
  if (cachedExcerpt === undefined) {
    const { dropExcerpt } = await import("../og")
    detail.excerpt = await dropExcerpt(row, detail.content)
  } else detail.excerpt = cachedExcerpt ?? undefined
  return detail
}

export async function draftBody(
  row: DropRow,
  draft: { markdown: string; updatedAt: number },
  origin: string,
  event?: H3Event,
) {
  const [{ renderMarkdownBody, withDocProperties }, { absoluteFavicons }, { linkImages }] = await Promise.all([
    import("../markdown-document"),
    import("../favicons"),
    import("../doc-images"),
  ])
  const { markdown } = await linkImages(draft.markdown, row, origin)
  const [rendered, labels] = await Promise.all([
    renderMarkdownBody(markdown, `previews/${row.id}.json`, event),
    labelsOf([row]),
  ])
  const html = await withDocProperties(rendered.html, {
    resources: resourcesOf(row),
    updatedAt: draft.updatedAt,
    label: labels.get(row.id) ?? null,
  })
  return { content: markdown, html: await absoluteFavicons(html, origin) }
}

function linkedSourceFolder(row: DropRow, who: Identity | null, days: number) {
  const parent = openableAncestors(row, who, days).at(-1)
  if (parent && parent.id === row.parentId) return { id: parent.id, title: parent.title }
}

export function openableAncestors(row: DropRow, who: Identity | null, days: number): DropCrumb[] {
  const above = row.ancestors ?? []
  return above
    .filter(
      (node, index) =>
        permissions({ ...resolveNode(node, above.slice(index + 1), days), ownerBanned: row.ownerBanned }, who).view,
    )
    .map((node) => ({ ...toCrumb(node), ...(node.kind === "site" && node.siteUrl ? { siteUrl: node.siteUrl } : {}) }))
    .reverse()
}

const notCommentImage = sql`NOT EXISTS (SELECT 1 FROM comment_attachments WHERE comment_attachments.drop_id = ${drops.id})`

async function attachmentsOf(row: DropRow, origin: string): Promise<DropAttachment[]> {
  const rows = await db
    .select({
      id: drops.id,
      kind: drops.kind,
      title: drops.title,
      filename: drops.filename,
      size: drops.size,
      blobKey: drops.blobKey,
    })
    .from(drops)
    .where(and(eq(drops.parentId, row.id), isNotNull(drops.blobKey), eq(drops.draftImage, false), notCommentImage))
    .limit(100)
  return rows.map(({ blobKey, ...file }) => ({ ...file, url: new URL(`/f/${blobKey}`, origin).href }))
}
