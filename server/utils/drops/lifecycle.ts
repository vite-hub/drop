import { and, eq, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { drops } from "../../databases/default/index"
import { slugify, dropPath } from "#shared/links"
import { DAY_MS, TEMPORARY_DAYS, TRASH_DAYS } from "#shared/expiry"
import { LIVE_EDITING } from "../live-drafts"
import { deleteRetainedDrop, deleteRetainedDrops } from "../quota-deletion"
import { commentCleanupFor, drainCommentCleanup, removeComments } from "../comments"
import { expiryPolicy, inTrash } from "../expiry"
import type { Identity } from "../identity"
import { logAudit } from "../logs"
import type { DropRow } from "./types"
import type { Save } from "../drop-actions"
import { drainBlobCleanup, deleteBlobKeys } from "./write"

export const trashDrop = (row: DropRow, now = Date.now()) =>
  db
    .update(drops)
    .set({ trashedAt: now, trashReason: "deleted" })
    .where(and(eq(drops.id, row.id), isNull(drops.trashedAt)))

const ROLE_TAKEN = {
  "notes-folder": "You already have a Browser notes folder. Move it to the Trash first, then restore this one.",
  notes: "You already have Browser notes for this site. Move them to the Trash first, then restore these.",
}

async function roleTaken(row: DropRow) {
  const same =
    row.role === "notes-folder"
      ? eq(drops.ownerId, row.ownerId)
      : and(eq(drops.parentId, row.parentId ?? ""), eq(drops.siteUrl, row.siteUrl ?? ""))
  const [other] = await db
    .select({ id: drops.id })
    .from(drops)
    .where(and(same, eq(drops.role, row.role!), isNull(drops.trashedAt), ne(drops.id, row.id)))
    .limit(1)
  return Boolean(other)
}

export async function restoreDrop(row: DropRow, now = Date.now(), save?: Save) {
  if (row.role && row.role !== "agent-image" && (await roleTaken(row)))
    throw new HTTPError({ status: 409, statusText: ROLE_TAKEN[row.role] })
  const update = db.update(drops).set({ trashedAt: null, trashReason: null, lastAccessedAt: now })
  // Direct callers can reuse the row they passed to trashDrop. Only a
  // recorded restore needs to match the snapshot that justified its action.
  if (!save) {
    await update.where(eq(drops.id, row.id))
    return
  }
  const stored = row.raw ?? row
  const unchanged =
    stored.trashedAt !== null
      ? eq(drops.trashedAt, stored.trashedAt)
      : and(
          or(isNull(drops.trashedAt), eq(drops.trashReason, "expired")),
          sql`${drops.lastAccessedAt} is ${stored.lastAccessedAt}`,
        )!
  await save(unchanged, update.where(and(eq(drops.id, row.id), unchanged)))
}

const DELETE_BATCH = 50
const CLEANUP_PAGES = 10

export async function deleteDrop(row: DropRow, gone = new Set<string>()) {
  await drainBlobCleanup()
  const tree = await db
    .select({ id: drops.id, kind: drops.kind, parentId: drops.parentId, version: drops.version })
    .from(drops).where(sql`${drops.id} IN (
      WITH RECURSIVE tree(id) AS (
        SELECT ${row.id} UNION SELECT child.id FROM drops child JOIN tree ON child.parent_id = tree.id
      ) SELECT id FROM tree WHERE id != ${row.id}
    )`)
  const children = Map.groupBy(tree, (node) => node.parentId)
  const doomed: (typeof tree)[number][] = []
  const visit = (node: (typeof tree)[number]) => {
    gone.add(node.id)
    for (const child of children.get(node.id) ?? []) if (!gone.has(child.id)) visit(child)
    doomed.push(node)
  }
  visit(row)
  const kinds = [row, ...tree]
  for (let at = 0; at < doomed.length; at += DELETE_BATCH) {
    const batch = await Promise.all(
      doomed.slice(at, at + DELETE_BATCH).map(async (node) => ({
        id: node.id,
        ...(await commentCleanupFor(node === row ? row : { ...node, ancestors: kinds })),
      })),
    )
    await removeComments(await deleteRetainedDrops(row.id, batch, deleteBlobKeys, LIVE_EDITING))
  }
}

const EMPTY_TRASH_BATCH = 16

export async function emptyTrash(who: Identity, event?: H3Event, before = Date.now()) {
  const roots = and(
    eq(drops.ownerId, who.userId),
    inTrash(expiryPolicy(event).days, before),
    or(isNull(drops.trashedAt), lte(drops.trashedAt, before)),
  )
  const tree = sql`WITH RECURSIVE tree(id) AS (
    SELECT ${drops.id} FROM ${drops} WHERE ${roots}
    UNION SELECT child.id FROM drops child JOIN tree ON child.parent_id = tree.id
  )`
  const leaf = sql`NOT EXISTS (SELECT 1 FROM drops child WHERE child.parent_id = ${drops.id})`
  const eligible = and(leaf, sql`${drops.id} IN (${tree} SELECT id FROM tree)`)
  const trashed = await db.select().from(drops).where(eligible).orderBy(drops.id).limit(EMPTY_TRASH_BATCH)
  let deleted = 0
  for (const row of trashed) {
    const sameParent = row.parentId === null ? isNull(drops.parentId) : eq(drops.parentId, row.parentId)
    const stillInTrash = sql`EXISTS (
      WITH RECURSIVE parents(id) AS (
        SELECT ${row.id}
        UNION SELECT node.parent_id FROM drops node JOIN parents ON node.id = parents.id WHERE node.parent_id IS NOT NULL
      ) SELECT 1 FROM ${drops} WHERE ${roots} AND ${drops.id} IN (SELECT id FROM parents)
    )`
    deleted += await deleteRetainedDrop(row, await commentCleanupFor(row), {
      eligible: and(leaf, sameParent, eq(drops.kind, row.kind), stillInTrash)!,
      drafts: LIVE_EDITING,
    })
  }
  await drainBlobCleanup()
  const [more] = await db.select({ id: drops.id }).from(drops).where(eligible).limit(1)
  logAudit(event, who, "trash.empty", { type: "user", id: who.userId, deleted })
  return more ? { deleted, next: before } : { deleted }
}

export async function deleteExpiredDrops(
  now: Date,
  limit = 50,
  note: (deleted: { id: string; owner: string; reason: string | null }) => void = () => {},
) {
  const at = now.getTime()
  const { days } = expiryPolicy()
  let expired = 0
  if (days) {
    const temporary = Math.min(TEMPORARY_DAYS, days)
    const lastSeen = sql`coalesce(${drops.lastAccessedAt}, ${drops.createdAt})`
    const moved = await db
      .update(drops)
      .set({
        trashedAt: sql`${lastSeen} + (CASE ${drops.lifetime} WHEN 'temporary' THEN ${temporary} ELSE ${days} END) * ${DAY_MS}`,
        trashReason: "expired",
      })
      .where(
        and(
          isNull(drops.trashedAt),
          isNull(drops.parentId),
          sql`${drops.lifetime} != 'keep'`,
          sql`${lastSeen} <= ${at} - (CASE ${drops.lifetime} WHEN 'temporary' THEN ${temporary} ELSE ${days} END) * ${DAY_MS}`,
        ),
      )
      .returning({ id: drops.id })
    expired = moved.length
  }
  const due = await db
    .select()
    .from(drops)
    .where(lte(drops.trashedAt, at - TRASH_DAYS * DAY_MS))
    .limit(limit)
  const orphans = await db
    .select()
    .from(drops)
    .where(and(isNotNull(drops.parentId), sql`NOT EXISTS (SELECT 1 FROM drops p WHERE p.id = ${drops.parentId})`))
    .limit(limit)
  await drainBlobCleanup(CLEANUP_PAGES)
  await drainCommentCleanup(CLEANUP_PAGES)
  for (const row of due) {
    await deleteDrop(row)
    note({ id: row.id, owner: row.ownerId, reason: row.trashReason })
  }
  for (const row of orphans) {
    await deleteDrop(row)
    note({ id: row.id, owner: row.ownerId, reason: "orphan" })
  }
  return { expired, purged: due.length, orphans: orphans.length }
}

export const dropPageUrl = (origin: string, drop: Pick<DropRow, "id" | "title" | "slug">) =>
  new URL(dropPath({ link: drop.id, slug: drop.slug ?? slugify(drop.title) }), origin).href
