import { eq, is, isNull, or, SQL, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import type * as v from "valibot"
import { db } from "vite-hub/database"
import { agentMetadata } from "#shared/agent"
import { actionRecorder } from "./drop-actions"
import { resourcesDiffer, saveResources } from "./resources"
import type { DropResource } from "#shared/types"
import type { DropPatchSchema } from "#shared/schemas"
import { isPublic, type Share } from "#shared/share"
import { slugify } from "#shared/links"
import { drops } from "../databases/default/index"
import { reviseDecisions } from "./decisions"
import {
  type DropRow,
  findDrop,
  lifetimeFields,
  noteDomain,
  openableAncestors,
  permissions,
  restoreDrop,
  toSummary,
  trashDrop,
} from "./drops"
import { embedResponse, openedEmbeds } from "./embed-access"
import { expiryPolicy, renewDrop } from "./expiry"
import { MAX_FOLDER_DESCRIPTION, moveNode, planFolderOrder, planPlacement, requireFolder } from "./folders"
import type { Identity } from "./identity"
import { notifyQueues } from "./inbox-notices"
import { logDrop } from "./logs"
import { linkAddress } from "./link-items"
import { derivedLink, isAttachment, itemCounts, parentNode, resolveNode, rootOf, uniqueSlug } from "./nodes"
import { requireKeepSlot } from "./quotas"
import { modeFor, shareFor } from "./share"
import { shareReviewFor } from "./trust"

export type DropChange = v.InferOutput<typeof DropPatchSchema>

export function requireMetadataChange(found: DropRow, body: Pick<DropChange, "folder" | "share" | "slug">) {
  if (isAttachment(found)) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  if (found.role && body.share !== undefined && body.share !== "private")
    throw new HTTPError({ status: 400, statusText: "Browser notes must stay private." })
  if (found.role && body.folder !== undefined && (body.folder || null) !== found.parentId)
    throw new HTTPError({ status: 400, statusText: "Browser notes cannot be moved to another folder." })
}

export async function updateDrop(
  found: DropRow,
  who: Identity,
  { agent, ...body }: DropChange,
  event?: H3Event,
  links?: DropResource[],
) {
  const can = permissions(found, who)
  const onlyTrash = body.trashed === true && Object.keys(body).length === 1
  const restoreOwnTrash = body.trashed === false && Object.keys(body).length === 1 && found.raw?.trashedAt != null
  const onlyPlace =
    (body.position !== undefined || body.order !== undefined) &&
    Object.keys(body).every((key) => key === "position" || key === "order")
  if ((isAttachment(found) && !restoreOwnTrash) || !(can.manage || (onlyTrash && can.trash) || (onlyPlace && can.view)))
    throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  if (body.trashed !== undefined && !can.owner && who.role !== "admin" && !(onlyTrash && can.trash))
    throw new HTTPError({ status: 403, statusText: "Only the owner can move this drop to Trash or restore it." })
  const described = found.kind === "folder" || found.kind === "link"
  if (body.description !== undefined && (!described || (found.teamFolder && who.actorKind !== "browser")))
    throw new HTTPError({
      status: 400,
      statusText: described
        ? "People describe team folders, in the browser."
        : "Only folders and links have a description.",
    })
  if (body.url !== undefined && found.kind !== "link")
    throw new HTTPError({ status: 400, statusText: "Only links have an address to change." })
  if (body.folder !== undefined || body.share !== undefined || body.slug !== undefined)
    requireMetadataChange(found, body)
  const { days } = expiryPolicy(event)
  const now = Date.now()
  const target = body.folder ? await requireFolder(body.folder, who, event, found) : null
  const place =
    body.position === undefined
      ? undefined
      : await planPlacement(
          body.folder !== undefined ? target : found.parentId ? await requireFolder(found.parentId, who, event) : null,
          found.id,
          body.position,
        )
  const order = body.order === undefined ? undefined : await planFolderOrder(found, body.order, who, event)
  const restoring = body.trashed === false && found.expired
  if (restoring) {
    const above = parentNode(found, days)
    if (above?.expired)
      throw new HTTPError({
        status: 409,
        message: `It's in ${trashedFolder(found, days).title}, which is in the Trash. Restore that folder.`,
      })
  } else if (found.expired && Object.keys(body).some((key) => key !== "trashed"))
    throw new HTTPError({ status: 409, statusText: "Restore this drop from Trash first." })
  const moved =
    body.folder === undefined
      ? found
      : { ...found, parentId: target?.id ?? null, ancestors: target ? [target, ...(target.ancestors ?? [])] : [] }
  if (body.lifetime !== undefined && moved.teamFolder)
    throw new HTTPError({ status: 400, statusText: "A team folder never expires." })
  if (body.lifetime !== undefined && moved.parentId)
    throw new HTTPError({
      status: 400,
      statusText: "Follows its folder's lifetime. Change the folder's lifetime or move it out first.",
    })
  const own = found.raw ?? found
  const share: { share?: Share; shareReview?: "pending" | "rejected" | null } = {}
  const [stored = own] =
    body.share === undefined
      ? []
      : await db.select({ share: drops.share }).from(drops).where(eq(drops.id, own.id)).limit(1)
  if (body.share !== undefined && body.share !== stored.share) {
    share.share = shareFor(body.share, { ...moved, team: modeFor(moved, event) === "team" }, event)
    if (isPublic(body.share) !== isPublic(stored.share))
      share.shareReview = isPublic(body.share) ? await shareReviewFor(moved.ownerId, event) : null
  }
  const title = {
    ...(body.title !== undefined ? { title: body.title } : {}),
    ...(body.description !== undefined
      ? { note: body.description.trim().slice(0, MAX_FOLDER_DESCRIPTION) || null }
      : {}),
    ...(body.url !== undefined ? { siteUrl: linkAddress(body.url) } : {}),
  }
  const life =
    body.lifetime !== undefined
      ? lifetimeFields(who, { lifetime: body.lifetime, keepReason: body.keepReason }, moved, event)
      : {}
  if (body.lifetime !== undefined)
    await requireKeepSlot(moved.ownerId, { lifetime: body.lifetime }, moved.lifetime === "keep", !moved.parentId)
  const slug =
    body.slug !== undefined
      ? { slug: await uniqueSlug(moved.parentId, slugify(body.slug), own.id), followsTitle: false }
      : body.title !== undefined && (own.followsTitle || own.slug === null)
        ? { slug: await uniqueSlug(moved.parentId, slugify(body.title), own.id), followsTitle: true }
        : {}
  const change = { ...share, ...life, ...slug, ...title }
  const fields = Object.keys(body)
  const only = fields.length === 1 && body.trashed !== undefined
  const action = only ? (body.trashed ? "trash" : "restore") : "update"
  const { save, commit } = actionRecorder(found, who, agentMetadata(agent))
  let drop = found
  if (restoring) {
    await restoreDrop(drop, now, save)
    drop = { ...drop, trashedAt: null, trashReason: null, lastAccessedAt: now, expired: false }
  }
  if (body.folder !== undefined) {
    await moveNode(drop, target, save)
  }
  if (place || order) {
    await place?.(drop.id, save)
    await order?.(save)
  }
  if (Object.keys(change).length) {
    const set = { ...change, ...(slug.followsTitle ? derivedLink(slug.slug) : {}) }
    const differs = Object.entries(set).map(([key, value]) => {
      // SAFETY: Object.entries gives set's own keys, each a column it writes.
      const column = drops[key as keyof typeof set]
      return sql`${column} is not ${is(value, SQL) ? value : sql.param(value, column)}`
    })
    await save(
      or(...differs)!,
      db
        .update(drops)
        .set({
          ...set,
          ...(title.siteUrl !== undefined
            ? {
                decisionsRevisedAt: sql`case when ${drops.siteUrl} is not ${title.siteUrl} then ${reviseDecisions(now)} else ${drops.decisionsRevisedAt} end`,
              }
            : {}),
        })
        .where(eq(drops.id, drop.id)),
    )
  }
  const renewed = body.renew || body.lifetime ? { lastAccessedAt: now } : {}
  if (renewed.lastAccessedAt) {
    const root = rootOf(moved)
    const differs = sql`${drops.lastAccessedAt} is not ${now}`
    await save(
      sql`exists (select 1 from ${drops} where ${drops.id} = ${root.id} and ${differs})`,
      renewDrop(root, now, differs),
    )
  }
  if (body.trashed === true && !drop.expired) await save(isNull(drops.trashedAt), trashDrop(drop, now))
  await commit(action, links ? { changes: resourcesDiffer(links), write: saveResources(drop, links) } : undefined)
  const trashed =
    body.trashed === true
      ? { trashedAt: drop.trashedAt ?? now, trashReason: drop.trashReason ?? ("deleted" as const), expired: true }
      : {}
  if (restoring) {
    const restored = await findDrop(drop.id, event)
    if (!restored || restored.expired)
      throw new HTTPError({ status: 409, statusText: "This drop changed during restore. Reload and try again." })
    drop = restored
  } else if (
    body.folder !== undefined ||
    place ||
    order ||
    slug.followsTitle ||
    stored.share !== own.share ||
    (drop.parentId && Object.keys(share).length)
  )
    drop = (await findDrop(drop.id, event)) ?? drop
  else drop = { ...drop, ...change, raw: { ...(drop.raw ?? drop), ...change } }
  if (drop.kind === "folder") await notifyQueues(event, drop.id)
  else await notifyQueues(event, found.parentId, drop.parentId)
  logDrop(event, drop, { change: action, fields })
  const updated = { ...drop, ...title, ...renewed, ...trashed }
  const summary = { ...toSummary(updated, undefined, days), ...(await noteDomain(updated)) }
  const embeds =
    (body.share !== undefined || body.folder !== undefined) && body.trashed !== true
      ? embedResponse(await openedEmbeds(drop.id, who, event))
      : {}
  return {
    ...summary,
    ...(body.folder !== undefined
      ? { ancestors: openableAncestors(updated, who, days), lifetimeFixed: rootOf(updated).teamFolder }
      : {}),
    ...(drop.kind === "folder" ? { items: (await itemCounts([drop.id])).get(drop.id) ?? 0 } : {}),
    ...embeds,
  }
}

function trashedFolder(drop: DropRow, days: number) {
  const above = drop.ancestors ?? []
  for (let index = above.length - 1; index >= 0; index--)
    if (resolveNode(above[index]!, above.slice(index + 1), days).expired) return above[index]!
  return above[0]!
}
