import { and, desc, eq, isNull, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { arrangeFolder, placeInFolder, type Position } from "#shared/folder-order"
import { newLink, slugify } from "#shared/links"
import { MAX_DEPTH } from "#shared/nodes"
import { isPublic, type Share } from "#shared/share"
import { drops } from "../databases/default/index"
import {
  type DropRow,
  findDropByRef,
  lifetimeFields,
  publicationFields,
  type LifetimeInput,
  permissions,
} from "./drops"
import type { AgentMetadata } from "#shared/agent"
import { inBatch, type Save } from "./drop-actions"
import type { Identity } from "./identity"
import { logDrop } from "./logs"
import { depthOf, derivedLink, heightOf, nextPlacedAt, touchFolder, uniqueSlug } from "./nodes"
import { requireKeepSlot, withDropQuota } from "./quotas"
import { modeFor, shareFor, sharePolicy } from "./share"
import { shareReviewFor } from "./trust"
import { runsTeam, teamOf, teamsEnabled } from "./teams"

export async function requireFolder(
  ref: string,
  who: Identity,
  event?: H3Event,
  moving?: DropRow,
  adding: "drop" | "folder" = "drop",
) {
  const folder = await findDropByRef(ref, event)
  const can = folder && permissions(folder, who)
  if (!folder || folder.kind !== "folder" || !can || !(can.manage || (folder.teamFolder && can.view)))
    throw new HTTPError({ status: 404, message: `No folder you can add to with id ${ref}.` })
  if (folder.expired)
    throw new HTTPError({ status: 409, message: `${folder.title} is in the Trash. Restore it first.` })
  if (moving && (folder.id === moving.id || folder.ancestors?.some((node) => node.id === moving.id)))
    throw new HTTPError({ status: 400, statusText: "A folder can't go inside itself." })
  const folderGoesIn = adding === "folder" || moving?.kind === "folder"
  if (folder.teamFolder) {
    if (folderGoesIn && !(moving ? moving.teamFolder : keepsTeamFolders(who, teamOf(folder))))
      throw new HTTPError({
        status: 403,
        statusText: `Only ${teamOf(folder) ? "the team's owner and admins" : "admins"} add folders to ${folder.title}, in the browser. Put the drops in it instead.`,
      })
    if (moving?.teamFolder && teamOf(moving) !== teamOf(folder))
      throw new HTTPError({ status: 400, statusText: "A team folder stays with its team." })
  } else if (moving && (folder.ownerId !== moving.ownerId || moving.teamFolder))
    throw new HTTPError({
      status: 400,
      statusText: moving.teamFolder
        ? "A team folder only goes in another team folder."
        : "A folder holds its owner's drops only.",
    })
  if (depthOf(folder) + (moving ? await heightOf(moving) : 1) > MAX_DEPTH)
    throw new HTTPError({ status: 400, statusText: `Folders nest ${MAX_DEPTH} levels deep at most.` })
  return folder
}

const keepsTeamFolders = (who: Identity, team: string | null) =>
  who.actorKind === "browser" && (team ? runsTeam(team, who) || who.role === "admin" : who.role === "admin")

export const MAX_FOLDER_DESCRIPTION = 2000

export async function createFolder(
  who: Identity,
  input: LifetimeInput & {
    title: string
    slug?: string
    folder?: DropRow
    share?: Share
    team?: boolean
    teamId?: string
    agent?: AgentMetadata
    role?: "notes-folder"
  },
  event?: H3Event,
) {
  const title = input.title.trim().slice(0, 160) || "Untitled folder"
  const parent = input.folder ?? null
  const team = Boolean(input.team || input.teamId || parent?.teamFolder)
  const teamDrop = sharePolicy(event).mode === "team"
  const teamId = teamDrop ? null : parent?.teamFolder ? teamOf(parent) : (input.teamId ?? null)
  if (team && !teamDrop && (!teamsEnabled(event) || !teamId))
    throw new HTTPError({
      status: 403,
      statusText: teamsEnabled(event)
        ? "Say which team the folder is for."
        : "Team folders need a team Drop (DROP_MODE=team), or teams (DROP_TEAMS).",
    })
  if (team && !keepsTeamFolders(who, teamId))
    throw new HTTPError({
      status: 403,
      statusText: teamId
        ? "Only the team's owner and admins make its folders, in the browser."
        : "Only admins make team folders, in the browser.",
    })
  if (team && parent && !parent.teamFolder)
    throw new HTTPError({ status: 400, statusText: "A team folder goes at the top, or in another team folder." })
  const ownerId = team ? who.userId : (parent?.ownerId ?? who.userId)
  const life = parent
    ? lifetimeFields(who, {}, parent, event)
    : team || input.role
      ? { lifetime: "keep" as const, keepReason: null }
      : lifetimeFields(who, input, null, event)
  await requireKeepSlot(ownerId, life, false, !parent && !team && !input.role)
  const share = input.role
    ? "private"
    : shareFor(
        input.share,
        { kind: "folder", teamFolder: team, nested: !!parent, team: team || modeFor(parent, event) === "team" },
        event,
      )
  const agent = who.actorKind === "agent" ? input.agent : null
  const note = input.note?.trim().slice(0, MAX_FOLDER_DESCRIPTION) || null
  return withDropQuota(ownerId, { drops: 0, bytes: 0, writes: 0 }, event, async (quota) => {
    const now = Date.now()
    const slug = await uniqueSlug(parent?.id ?? null, (input.slug && slugify(input.slug)) || slugify(title))
    const row: DropRow = {
      id: newLink(),
      ownerId,
      kind: "folder",
      title,
      filename: `${slug || "folder"}/`,
      blobKey: null,
      contentType: null,
      size: 0,
      version: 1,
      slug,
      share,
      followsTitle: false,
      teamFolder: team,
      teamId,
      shareReview: isPublic(share) ? await shareReviewFor(ownerId, event) : null,
      quarantinedAt: null,
      actorKind: who.actorKind,
      actorName: who.actorName,
      agent: agent ?? null,
      sessionPublisherId: agent?.session ? who.userId : null,
      publisherId: who.userId,
      createdAt: now,
      updatedAt: now,
      placedAt: await nextPlacedAt(parent?.id, now),
      lastAccessedAt: now,
      ...publicationFields(who, input),
      ...life,
      note,
      trashedAt: null,
      trashReason: null,
      parentId: parent?.id ?? null,
      parentVersion: null,
      siteUrl: null,
      publishToken: null,
      draftImage: false,
      resources: null,
      previewPulls: null,
      server: null,
      connectionApproval: null,
      role: input.role ?? null,
      labelKey: null,
      labelNumber: null,
      decisions: null,
      decisionsRevisedAt: null,
      pageActions: null,
    }
    await quota.commit([db.insert(drops).values(row), ...(parent ? [touchFolder(parent.id, now)] : [])])
    logDrop(event, row, { change: "create" })
    return row
  })
}

export async function moveNode(drop: DropRow, target: DropRow | null, save: Save) {
  if ((target?.id ?? null) === drop.parentId) return
  const now = Date.now()
  const own = drop.raw ?? drop
  const derived = own.followsTitle || own.slug === null
  const slug = await uniqueSlug(target?.id ?? null, derived ? slugify(own.title) : own.slug!, own.id)
  const life = target ? {} : { lifetime: drop.lifetime, keepReason: drop.keepReason, lastAccessedAt: now }
  const moving = sql`${drops.parentId} is not ${target?.id ?? null}`
  const move = db
    .update(drops)
    .set({
      parentId: target?.id ?? null,
      ...(derived ? derivedLink(slug) : { slug }),
      placedAt: await nextPlacedAt(target?.id, now),
      ...life,
    })
    .where(and(eq(drops.id, drop.id), moving))
  await save(
    moving,
    move,
    ...(target
      ? [
          db
            .update(drops)
            .set({ updatedAt: now })
            .where(and(eq(drops.id, target.id), sql`changes() = 1`)),
        ]
      : []),
  )
}

const siblingsOf = (folderId: string) =>
  db
    .select({ id: drops.id, placedAt: drops.placedAt })
    .from(drops)
    .where(and(eq(drops.parentId, folderId), isNull(drops.trashedAt)))
    .orderBy(desc(drops.placedAt))
    .limit(500)

async function writePlaces(folderId: string, places: Map<string, number>, save: Save) {
  if (!places.size) return
  const ranks = JSON.stringify(Object.fromEntries(places))
  // A retry can assign fresh timestamps without moving anything. Compare the
  // visible order inside the batch, after any concurrent placement has landed.
  const reordered = sql`exists (
    select 1 from (
      select row_number() over (order by child.placed_at desc, child.id) as previous,
             row_number() over (order by coalesce(plan.value, child.placed_at) desc, child.id) as proposed
      from ${drops} as child
      left join json_each(${ranks}) as plan on plan.key = child.id
      where child.parent_id = ${folderId} and child.trashed_at is null
    ) where previous != proposed
  )`
  await save(
    reordered,
    db
      .update(drops)
      .set({ placedAt: sql`(select value from json_each(${ranks}) where key = "drops"."id")` })
      .where(and(eq(drops.parentId, folderId), sql`${drops.id} in (select key from json_each(${ranks}))`, reordered)),
  )
}

export async function planPlacement(folder: DropRow | null, id: string | undefined, position: Position) {
  if (!folder) throw new HTTPError({ status: 400, statusText: "Only a drop in a folder has a place." })
  const places = placeInFolder(await siblingsOf(folder.id), id ?? "", position, Date.now())
  if (!places)
    throw new HTTPError({ status: 400, statusText: `before and after take a drop that's in ${folder.title}.` })
  return (dropId: string, save = inBatch) =>
    writePlaces(folder.id, new Map([...places].map(([key, rank]) => [key || dropId, rank])), save)
}

export async function planFolderOrder(folder: DropRow, ids: string[], who: Identity, event?: H3Event) {
  if (folder.kind !== "folder") throw new HTTPError({ status: 400, statusText: "Only a folder has an order." })
  await requireFolder(folder.id, who, event)
  const siblings = await siblingsOf(folder.id)
  const inside = new Set(siblings.map((item) => item.id))
  const stray = ids.find((id) => !inside.has(id))
  if (stray !== undefined) throw new HTTPError({ status: 400, statusText: `${stray} isn't in ${folder.title}.` })
  if (new Set(ids).size !== ids.length) throw new HTTPError({ status: 400, statusText: "Name each drop once." })
  const places = arrangeFolder(siblings, ids, Date.now())
  return (save = inBatch) => writePlaces(folder.id, places, save)
}
