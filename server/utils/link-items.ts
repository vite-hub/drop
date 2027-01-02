import type { AgentMetadata } from "#shared/agent"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { newLink, slugify } from "#shared/links"
import { linkSource, MAX_RESOURCE_URL, pullRequestOf, resourceUrl } from "#shared/resources"
import type { DropDecision, PreviewPulls } from "#shared/types"
import { siteHost } from "#shared/review"
import { isPublic, type Share } from "#shared/share"
import { drops } from "../databases/default/index"
import { type DropRow, lifetimeFields, publicationFields, type LifetimeInput } from "./drops"
import type { Identity } from "./identity"
import { labeler, type Labeler } from "./labels"
import { notifyQueues } from "./inbox-notices"
import { logDrop } from "./logs"
import { nextPlacedAt, touchFolder, uniqueSlug } from "./nodes"
import { requireKeepSlot, withDropQuota } from "./quotas"
import { modeFor, shareFor } from "./share"
import { shareReviewFor } from "./trust"

export function linkAddress(url: string) {
  const href = url.length <= MAX_RESOURCE_URL ? resourceUrl(url) : null
  if (!href) throw new HTTPError({ status: 400, message: `${url} isn't a link: use https, or http on localhost.` })
  return href
}

const PullRequest = v.object({ title: v.string() })

async function pullRequestTitle(href: string): Promise<string | null> {
  const pull = pullRequestOf(href)
  if (!pull) return null
  try {
    const response = await fetch(`https://api.github.com/repos/${pull.repo}/pulls/${pull.number}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "vitehub-drop" },
      signal: AbortSignal.timeout(3000),
    })
    const parsed = response.ok ? v.safeParse(PullRequest, await response.json()) : null
    return parsed?.success ? parsed.output.title.trim() || null : null
  } catch {
    return null
  }
}

const linkTitle = async (href: string, title?: string) =>
  (title?.trim() || (await pullRequestTitle(href)) || linkSource(href)).slice(0, 160)

export type UrlDropInput = LifetimeInput & {
  agent?: AgentMetadata
  url: string
  title?: string
  slug?: string
  share?: Share
  folder?: DropRow
  decisions?: DropDecision[]
}

export function createLinkDrop(who: Identity, input: UrlDropInput, event?: H3Event) {
  return createUrlDrop(who, input, null, event)
}

export async function createUrlDrop(
  who: Identity,
  input: UrlDropInput,
  site: {
    url: string
    folder: DropRow | null
    previewPulls: PreviewPulls | null
    role?: "notes"
    labeler?: Labeler
  } | null,
  event?: H3Event,
) {
  const kind = site ? "site" : "link"
  const href = site ? site.url : linkAddress(input.url)
  const folder = site ? site.folder : (input.folder ?? null)
  const ownerId = folder && !folder.teamFolder ? folder.ownerId : who.userId
  const life = folder ? lifetimeFields(who, {}, folder, event) : lifetimeFields(who, input, null, event)
  await requireKeepSlot(ownerId, life, false, !folder)
  const labelled = site && !site.role ? await (site.labeler ?? labeler(undefined))(ownerId) : undefined
  const mode = modeFor(folder, event)
  const share = site?.role
    ? "private"
    : shareFor(input.share, { kind, team: mode === "team", nested: !!input.folder }, event)
  const linkName = site ? undefined : await linkTitle(href, input.title)
  return withDropQuota(ownerId, { drops: 1, bytes: 0, writes: 0 }, event, async (quota) => {
    const now = Date.now()
    const filename = site ? siteHost(href) : new URL(href).hostname
    const title = linkName ?? (input.title?.trim() || filename).slice(0, 160)
    const row: DropRow = {
      id: newLink(),
      ownerId,
      kind,
      title,
      filename,
      blobKey: null,
      contentType: null,
      size: 0,
      version: 1,
      slug: await uniqueSlug(folder?.id ?? null, (input.slug && slugify(input.slug)) || slugify(title)),
      share,
      publicUntil: null,
      followsTitle: false,
      teamFolder: false,
      shareReview: isPublic(share) ? await shareReviewFor(ownerId, event) : null,
      quarantinedAt: null,
      actorKind: who.actorKind,
      actorName: who.actorName,
      agent: who.actorKind === "agent" ? (input.agent ?? null) : null,
      sessionPublisherId: who.actorKind === "agent" && input.agent?.session ? who.userId : null,
      publisherId: who.userId,
      createdAt: now,
      updatedAt: now,
      placedAt: await nextPlacedAt(folder?.id, now),
      lastAccessedAt: now,
      ...publicationFields(who, input),
      ...life,
      note: input.note?.trim() || null,
      trashedAt: null,
      trashReason: null,
      parentId: folder?.id ?? null,
      parentVersion: null,
      siteUrl: href,
      publishToken: null,
      draftImage: false,
      teamId: null,
      resources: null,
      previewPulls: site?.previewPulls ?? null,
      server: null,
      connectionApproval: null,
      role: site?.role ?? null,
      labelKey: labelled?.labelKey ?? null,
      labelNumber: labelled?.labelNumber ?? null,
      decisions: input.decisions ?? null,
      decisionsRevisedAt: null,
      pageActions: null,
      agentProject: null,
    }
    await quota.commit([db.insert(drops).values(row), ...(folder ? [touchFolder(folder.id, now)] : [])])
    if (!row.role) await notifyQueues(event, row.parentId)
    logDrop(event, row, { change: "create" })
    return row
  })
}
