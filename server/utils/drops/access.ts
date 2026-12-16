import { parse } from "tldts"
import type { drops } from "../../databases/default/index"
import { declaredAgent } from "#shared/agents"
import { slugify } from "#shared/links"
import type { DropCrumb, DropSummary } from "#shared/types"
import { expiresAt } from "#shared/expiry"
import { isPublic, type Share, shareLevel } from "#shared/share"
import type { Identity } from "../identity"
import { type Grant, inTeamFolder } from "../nodes"
import { expiryPolicy } from "../expiry"
import { shareNow, sharePolicy } from "../share"
import { onTeam, runsTeam, teamOf } from "../teams"
import { invitationFor } from "./invitations"
import type { DropRow } from "./types"
export function permissions(drop: DropRow, who: Identity | null, action?: "live-draft") {
  const admin = Boolean(who && who.role === "admin")
  if (drop.quarantinedAt)
    return {
      owner: false,
      view: false,
      comment: false,
      edit: false,
      manage: Boolean(!drop.draftImage && who && (who.userId === drop.ownerId || admin)),
      trash: false,
    }
  const owner = Boolean(who && who.userId === drop.ownerId)
  const team = teamOf(drop)
  const grants = grantsOf(drop)
  const level = levelOf(drop, who, grants)
  const personal = who && invitationFor(drop, who.userId)
  const available = !drop.ownerBanned
  const live = available && !drop.expired
  if (drop.draftImage)
    return {
      owner,
      view:
        live &&
        drop.ancestors?.[0]?.kind === "markdown" &&
        who?.actorKind === "browser" &&
        (owner || admin || level >= 2),
      comment: false,
      edit: false,
      manage: false,
      trash: false,
    }
  const manage = drop.teamFolder ? admin || (who?.actorKind === "browser" && runsTeam(team, who)) : owner || admin
  const editGrants = action === "live-draft" ? grants.filter((grant) => !grant.publishOnly) : grants
  const editLevel = editGrants === grants ? level : levelOf(drop, who, editGrants)
  const agentsEdit = editGrants.some((grant) => grant.share === "public_edit" && levelFor(grant, drop, who) >= 2)
  return {
    owner,
    view: available && (owner || admin || level >= 0 || Boolean(personal)),
    comment: live && (owner || admin || level >= 1 || personal?.role === "comment"),
    edit: live && (owner || admin || (editLevel >= 2 && (who?.actorKind === "browser" || agentsEdit))),
    manage,
    trash: manage || (live && who?.actorKind === "browser" && !drop.teamFolder && inTeamFolder(drop) && level >= 0),
  }
}

function grantsOf(drop: DropRow) {
  const held: Share | null = sharePolicy().mode === "team" || teamOf(drop) ? "team" : null
  return (drop.grants ?? (drop.share === "private" ? [] : [{ share: drop.share }])).flatMap((grant) =>
    drop.shareReview && isPublic(grant.share) ? (held ? [{ share: held }] : []) : [grant],
  )
}

export const levelOf = (drop: DropRow, who: Reader, grants = grantsOf(drop)) =>
  drop.expired ? -1 : Math.max(-1, ...grants.map((grant) => levelFor(grant, drop, who)))

type Reader = Pick<Identity, "teams"> | null

function levelFor(grant: Grant, drop: DropRow, who: Reader) {
  if (grant.share === "public_edit" && drop.kind === "folder") return 1
  if (isPublic(grant.share)) return shareLevel(grant.share, who !== null)
  return shareLevel(grant.share, onTeam(teamOf(drop), who, sharePolicy().mode === "team"))
}

export const reaches = (drop: DropRow, who: Identity | null) =>
  Boolean(who && invitationFor(drop, who.userId)) ||
  (drop.grants ?? [{ share: drop.share }]).some((grant: Grant) => levelFor(grant, drop, who) >= 0)

export const expiredLink = (drop: DropRow | null, who: Identity | null) =>
  Boolean(
    drop?.expired &&
    reaches(drop, who) &&
    !drop.shareReview &&
    !drop.ownerBanned &&
    !drop.quarantinedAt &&
    !permissions(drop, who).view,
  )

export const waitingForReview = (drop: DropRow | null, who: Identity | null) =>
  Boolean(
    drop &&
    !drop.ownerBanned &&
    !drop.quarantinedAt &&
    reaches(drop, who) &&
    drop.shareReview === "pending" &&
    !permissions(drop, who).view,
  )

export function siteDomain(url: string) {
  const { domain, hostname } = parse(url, { allowPrivateDomains: true })
  return domain ?? hostname ?? url
}

function harnessOf({ actorKind, actorName, agent }: DropRow) {
  const writer = actorKind === "agent" ? declaredAgent(actorName, agent?.harness) : null
  return writer?.via ? { harness: writer.label } : {}
}

export function toSummary(row: DropRow, paths?: string[], days = expiryPolicy().days): DropSummary {
  const expires = expiresAt(row, days)
  return {
    id: row.id,
    link: row.id,
    slug: row.slug ?? slugify(row.title),
    kind: row.kind,
    title: row.title,
    filename: row.filename,
    size: row.size,
    version: row.version,
    shareReview: row.shareReview,
    quarantinedAt: row.quarantinedAt,
    share: row.share,
    publicUntil: openUntil(row.raw ?? row),
    actorKind: row.actorKind,
    actorName: row.actorName,
    ...harnessOf(row),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    placedAt: row.placedAt,
    ...(paths ? { paths } : {}),
    expiresAt: expires,
    lifetime: row.lifetime,
    keepReason: row.keepReason,
    note: row.note,
    parentId: row.parentId,
    trashedAt: row.trashedAt ?? (row.expired && expires !== null ? expires : null),
    trashReason: row.trashReason ?? (row.expired ? "expired" : null),
    ...(row.kind === "folder" && row.teamFolder ? { teamFolder: true } : {}),
    ...(row.kind === "link" && row.siteUrl ? { href: row.siteUrl } : {}),
    ...(row.kind === "app" && row.server ? { server: row.server } : {}),
    ...(row.role ? { role: row.role } : {}),
    ...(row.role === "notes" && row.siteUrl ? { domain: siteDomain(row.siteUrl) } : {}),
    ...(teamOf(row) ? { team: teamOf(row)! } : {}),
    ...(row.sharedFrom && row.raw ? { sharedFrom: row.sharedFrom, ownShare: row.raw.share } : {}),
  }
}

const openUntil = (own: typeof drops.$inferSelect) =>
  isPublic(own.share) && isPublic(shareNow(own)) ? own.publicUntil : null

export const toCrumb = (row: typeof drops.$inferSelect): DropCrumb => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  link: row.id,
  slug: row.slug ?? slugify(row.title),
})
