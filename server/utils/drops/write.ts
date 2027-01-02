import { addedResources } from "../resources"
import { commentAnchorWrites, restoreCommentAnchors } from "./comment-anchors"
import { publicationSession } from "../agent-mentions"
import type { AgentMetadata } from "#shared/agent"
import { and, eq, exists, gt, inArray, isNotNull, isNull, lte, ne, notExists, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { blob, detectContentType } from "vite-hub/blob"
import { chunkParameters, db } from "vite-hub/database"
import {
  blobCleanup,
  dropApprovals,
  dropDecisionKeys,
  dropFiles,
  drops,
  dropVersions,
  suggestionAcceptances,
} from "../../databases/default/index"
import { isUntitled, newLink, slugify } from "#shared/links"
import { BOARD_CONTENT_TYPE, BOARD_EXTENSION, emptyBoard, parseBoard, serializeBoard } from "#shared/board"
import { kindFromFilename, titleFromSource, videoType } from "#shared/plans"
import { refreshLatest } from "../live-drafts"
import { consumeUpload, type StagedApp } from "../app-upload"
import type { ServerArchive } from "../app-archive"
import { clearAgentDraft } from "../agent-drafts"
import { deleteMarkdownCache } from "../markdown-cache"
import { appLinkIssues, contentTypeOf } from "#shared/project-bundle"
import { isPublic, PUBLIC_SHARES, type Share } from "#shared/share"
import { MAX_KEEP_REASON } from "#shared/expiry"
import { shareReviewFor } from "../trust"
import type { Identity } from "../identity"
import { notifyQueues } from "../inbox-notices"
import { afterSave, background, logDrop } from "../logs"
import { checkAppSize, ownerFileBytes, requireFileSize, requireKeepSlot, withDropQuota } from "../quotas"
import { expiryPolicy } from "../expiry"
import { nextPlacedAt, touchFolder, uniqueSlug, withAncestors } from "../nodes"
import { modeFor, shareFor } from "../share"
import { textStatements } from "../search"
import { docPolls } from "../decision-polls"
import type { PageAction } from "#shared/page-actions"
import type { DropDecision, DropKind, DropResource } from "#shared/types"
import { labeler, type Labeler } from "../labels"
import type { DropRow, LifetimeInput } from "./types"
import { MAX_FILE_BYTES } from "#shared/schemas"
import { hex, sha256 } from "#shared/utils/bytes"
import { editorImageExtension } from "#shared/editor-images"
import { liveRoom, liveToken, matchesRevision } from "./revision"
import { permissions } from "./access"
import { approvalOf, findDrop, findDropByBlob, readText, storageFailure } from "./query"

const Unavailable = v.object({ status: v.literal(503) })

export const storedFilename = (name: string) => name.replace(/[/\\]/g, "-").slice(0, 200) || "drop"

export const ONLY_HTML_ACTIONS = "Only an HTML drop takes actions. Leave them out."
const LIVE_VERSION_MS = 5 * 60_000
const TEXT_KINDS = new Set(["markdown", "html"])
const FILE_LINK = /\/f\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,16})/gi

async function referencedFileKeys(html: string, origin?: string) {
  const keys = new Set<string>()
  const { htmlToMarkdown } = await import("mdream")
  htmlToMarkdown(html, {
    format: "text",
    extraction: {
      "img[src], a[href]": ({ tagName, attributes }) => {
        const reference = tagName === "img" ? attributes.src : attributes.href
        if (!reference || !(reference.startsWith("/") || /^https?:\/\//i.test(reference))) return
        const url = origin ? URL.parse(reference, origin) : null
        const path = origin ? (url?.origin === origin ? url.pathname : "") : reference
        const [match] = path.matchAll(FILE_LINK)
        if (match?.[1] && match[0] === path) keys.add(match[1])
      },
    },
  })
  return [...keys]
}

function adoptAttachments(doc: DropRow, source: string) {
  const keys = [...new Set([...source.matchAll(FILE_LINK)].map((match) => match[1]!))]
  return chunkParameters(keys, { reserved: 10 }).map((chunk) =>
    db
      .update(drops)
      .set({ parentId: doc.id })
      .where(
        and(
          inArray(drops.blobKey, chunk),
          eq(drops.ownerId, doc.ownerId),
          inArray(drops.kind, ["image", "file"]),
          isNull(drops.parentId),
          isNull(drops.trashedAt),
          ne(drops.id, doc.id),
        ),
      ),
  )
}

export function publicationFields(
  who: Identity,
  input: LifetimeInput & { taskFolderId?: string },
  previous?: DropRow | null,
): Pick<DropRow, "publicationIntent" | "publicationActorKind" | "ownerFirstOpenedAt" | "ownerLastOpenedAt"> {
  return {
    publicationIntent: previous
      ? previous.publicationIntent
      : who.actorKind === "browser" && !input.taskFolderId
        ? "explicit"
        : (input.publicationIntent ?? "unknown"),
    publicationActorKind: previous
      ? (previous.publicationActorKind ?? (previous.version === 1 ? previous.actorKind : null))
      : who.actorKind,
    ownerFirstOpenedAt: previous?.ownerFirstOpenedAt ?? null,
    ownerLastOpenedAt: previous?.ownerLastOpenedAt ?? null,
  }
}

export function lifetimeFields(
  who: Identity,
  input: LifetimeInput,
  previous: Pick<DropRow, "lifetime" | "keepReason"> | null,
  event?: H3Event,
) {
  const lifetime = input.lifetime ?? previous?.lifetime ?? "review"
  if (lifetime !== "keep") return { lifetime, keepReason: null }
  if (!input.lifetime) return { lifetime, keepReason: previous?.keepReason ?? null }
  if (!expiryPolicy(event).custom && who.role !== "admin")
    throw new HTTPError({ status: 403, statusText: "Only admins can keep drops on this Drop. Use review instead." })
  const reason = input.keepReason?.trim().replace(/\s+/g, " ")
  if (who.actorKind === "agent" && !reason)
    throw new HTTPError({
      status: 400,
      statusText: "Say why this drop should be kept (keepReason), for example the pull request it belongs to.",
    })
  if (reason && reason.length > MAX_KEEP_REASON)
    throw new HTTPError({ status: 400, statusText: `Keep the reason under ${MAX_KEEP_REASON} characters.` })
  return { lifetime, keepReason: who.actorKind === "agent" ? reason! : null }
}

function settingsAsked(
  before: DropRow,
  next: DropRow,
  title: string | undefined,
  input: LifetimeInput & { share?: Share; slug?: string },
) {
  return {
    title: title?.trim()
      ? next.title
      : sql`CASE WHEN ${drops.title} = ${before.title} THEN ${next.title} ELSE ${drops.title} END`,
    slug:
      input.slug && slugify(input.slug)
        ? next.slug
        : before.followsTitle
          ? sql`CASE WHEN ${drops.followsTitle} AND ${drops.title} = ${before.title} AND ${drops.parentId} IS ${before.parentId} THEN ${next.slug} ELSE ${drops.slug} END`
          : before.slug
            ? undefined
            : sql`coalesce(nullif(${drops.slug}, ''), ${next.slug})`,
    followsTitle: input.slug
      ? false
      : before.slug === null
        ? sql`CASE WHEN ${drops.slug} IS NULL THEN ${Number(next.followsTitle)} ELSE ${drops.followsTitle} END`
        : undefined,
    lifetime: input.lifetime && next.lifetime,
    keepReason: input.lifetime && next.keepReason,
    share: input.share && next.share,
    shareReview: input.share
      ? isPublic(next.share)
        ? sql`CASE WHEN (${inArray(drops.share, [...PUBLIC_SHARES])} AND (${isPublic(before.share) ? 0 : 1} OR ${drops.shareReview} IS NOT ${before.shareReview})) THEN ${drops.shareReview} ELSE ${next.shareReview} END`
        : next.shareReview
      : sql`CASE WHEN ${drops.share} = ${before.share} AND ${drops.shareReview} IS ${before.shareReview} THEN ${next.shareReview} ELSE ${drops.shareReview} END`,
  }
}

async function readPublishedSettings(row: DropRow) {
  const [saved] = await db
    .select()
    .from(drops)
    .where(
      and(
        eq(drops.id, row.id),
        eq(drops.version, row.version),
        row.blobKey ? eq(drops.blobKey, row.blobKey) : undefined,
      ),
    )
  if (saved) Object.assign(row, saved)
}

export async function queueBlobCleanup(keys: string[], cleanupNotBefore: number) {
  const unique = [...new Set(keys)]
  if (!unique.length) return
  try {
    for (const chunk of chunkParameters(unique, { per: 3 }))
      await db
        .insert(blobCleanup)
        .values(chunk.map((blobKey) => ({ id: crypto.randomUUID(), blobKey, createdAt: cleanupNotBefore })))
        .onConflictDoNothing()
  } catch (error) {
    background.error({ action: "blob-cleanup-queue", error: String(error) })
  }
}

const BLOB_DRAIN_PAGE = 90

export async function drainBlobCleanup(pages = 1) {
  let after = ""
  for (let page = 0; page < pages; page++) {
    const keys = (
      await db
        .select({ key: blobCleanup.blobKey })
        .from(blobCleanup)
        .where(and(lte(blobCleanup.createdAt, Date.now()), gt(blobCleanup.blobKey, after)))
        .orderBy(blobCleanup.blobKey)
        .limit(BLOB_DRAIN_PAGE)
    ).map((item) => item.key)
    await deleteBlobKeys(keys)
    if (keys.length < BLOB_DRAIN_PAGE) return
    after = keys.at(-1)!
  }
}

export async function deleteBlobKeys(keys: string[], cleanupNotBefore = Date.now()) {
  const unique = [...new Set(keys)]
  if (!unique.length) return
  try {
    await Promise.all(unique.map(deleteMarkdownCache))
  } catch (error) {
    background.error({ action: "markdown-cache-cleanup", error: String(error) })
    await queueBlobCleanup(unique, cleanupNotBefore)
    return
  }
  const [error] = await blob.delete(unique)
  if (error) {
    background.error({ action: "blob-cleanup", error: error.message, keys: unique.length })
    await queueBlobCleanup(unique, cleanupNotBefore)
    return
  }
  for (const chunk of chunkParameters(unique, { reserved: 10 }))
    await afterSave(db.delete(blobCleanup).where(inArray(blobCleanup.blobKey, chunk)), "blob-cleanup-done")
}

export function requireBase(latest: Pick<DropRow, "id" | "version">, base: number | undefined) {
  if (base !== undefined && base !== latest.version)
    throw new HTTPError({
      status: 409,
      data: { head: { id: latest.id, version: latest.version } },
      message: `v${latest.version} is the latest version of ${latest.id}, not v${base}, so nothing was published. Call read_drop for ${latest.id} again, carry its changes and comments into your version, and publish with base: ${latest.version}.`,
    })
}

export function requirePublishBase(
  latest: DropRow,
  who: Identity,
  input: { base?: number; revision?: string; live?: { digest: string } } & Partial<
    Record<"share" | "lifetime" | "keepReason" | "folder" | "slug" | "position" | "label", unknown>
  >,
) {
  if (!permissions(latest, who).manage) {
    const owned = (["share", "lifetime", "keepReason", "folder", "slug", "position", "label"] as const).filter(
      (key) => input[key] !== undefined,
    )
    if (owned.length)
      throw new HTTPError({
        status: 403,
        message: `Only the drop's owner changes ${owned.join(", ")}. Publish the content and a note without them.`,
      })
    if (input.base === undefined)
      throw new HTTPError({
        status: 400,
        message: `${latest.id} isn't yours: pass base, the version you read with read_drop, so your version builds on the latest.`,
      })
  }
  requireBase(latest, input.base)
  if (input.live) {
    if (latest.blobKey !== input.live.digest)
      throw new HTTPError({ status: 409, message: "The document changed while saving." })
    return
  }
  if ((input.base !== undefined || input.revision !== undefined) && !matchesRevision(latest, input.revision))
    throw new HTTPError({
      status: 409,
      data: { head: { id: latest.id, version: latest.version } },
      message: `The text of ${latest.id} changed. Call read_drop again and publish with its version as base and its revision.`,
    })
}

async function requireHumanTexts(blobKey: string | null, text: string | undefined, event?: H3Event) {
  const { humanTexts, renderMarkdownCached } = await import("../markdown-document")
  const written = blobKey
    ? await humanTexts((await renderMarkdownCached(blobKey, () => readText(blobKey), event)).source)
    : []
  const published = await humanTexts(text ?? "")
  written.sort()
  published.sort()
  if (written.length !== published.length || written.some((item, index) => item !== published[index]))
    throw new HTTPError({
      status: 409,
      message: `Nothing was published: only people change the text of a Human only block (::draft). Keep each existing ::draft block's id, author and text unchanged. Write suggestions only in #reply slots.`,
    })
}

export async function createDocDrop(
  who: Identity,
  input: LifetimeInput & {
    agent?: AgentMetadata
    base?: number
    revision?: string
    filename: string
    bytes: Uint8Array
    title?: string
    slug?: string
    nameFromSlug?: boolean
    supersedes?: string
    live?: {
      documentId: string
      digest: string
      editorCount: number
      links?: DropResource[]
      fields?: Record<string, unknown>
    }
    acceptedSuggestion?: { id: string; updatedAt: number }
    undoneSuggestionId?: string
    share?: Share
    folder?: DropRow
    attachment?: DropRow
    decisionKey?: string
    taskFolderId?: string
    decisions?: DropDecision[]
    actions?: PageAction[]
    labeler?: Labeler
  },
  event?: H3Event,
) {
  await drainBlobCleanup()
  let filename = storedFilename(input.filename)
  const file = { name: filename, size: input.bytes.byteLength }
  requireFileSize(file)
  let contentType = detectContentType(input.bytes) ?? "application/octet-stream"
  const { attachment } = input
  if (attachment) {
    const imageExtension = editorImageExtension(contentType)
    if (!imageExtension)
      throw new HTTPError({ status: 415, statusText: "Choose a PNG, JPEG, GIF, WebP, or BMP image." })
    filename = `${filename.replace(/\.[a-z0-9]{1,16}$/i, "") || "image"}${imageExtension}`
  }
  const extension = filename.match(/\.[a-z0-9]{1,16}$/i)?.[0].toLowerCase() ?? ""
  let kind: DropKind = kindFromFilename(filename)
  let text: string | undefined
  if ([".md", ".markdown", ".html", ".htm", ".txt"].includes(extension)) {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(input.bytes)
    } catch {
      throw new HTTPError({
        status: 400,
        statusText: `${kind === "html" ? "HTML" : "Text"} files must contain valid UTF-8.`,
      })
    }
    contentType = kind === "html" ? "text/html; charset=utf-8" : "text/markdown; charset=utf-8"
  }
  if (extension === BOARD_EXTENSION) {
    try {
      const board = input.bytes.byteLength
        ? parseBoard(new TextDecoder("utf-8", { fatal: true }).decode(input.bytes))
        : emptyBoard()
      text = serializeBoard(board)
      input = { ...input, bytes: new TextEncoder().encode(text) }
    } catch {
      throw new HTTPError({ status: 400, statusText: "That isn't a board this Drop can read." })
    }
    kind = "board"
    contentType = BOARD_CONTENT_TYPE
  }
  if (kind === "file" && contentType.startsWith("image/")) kind = "image"
  if (kind === "file" && contentType === "application/octet-stream") contentType = videoType(filename) ?? contentType

  let previous: DropRow | null = null
  if (input.supersedes) {
    const target = (await findDrop(input.supersedes, event)) ?? (await findDropByBlob(input.supersedes, event))
    const found = target?.head ? await findDrop(target.id, event) : target
    const can = found && permissions(found, who, input.live ? "live-draft" : undefined)
    if (found?.expired && can && can.manage)
      throw new HTTPError({
        status: 409,
        statusText: "That drop is in the Trash. Restore it first, or publish a new drop.",
      })
    if (found && can && can.edit) {
      if (found.kind === "app")
        throw new HTTPError({ status: 400, statusText: "That drop is an app; publish its next version with files." })
      if (found.kind === "link")
        throw new HTTPError({
          status: 400,
          statusText: "That drop is a link, which has no versions. Change it with update_drop.",
        })
      if (!can.manage && kind !== found.kind)
        throw new HTTPError({ status: 403, statusText: "Only the drop's owner can change what kind of file it is." })
      requirePublishBase(found, who, input)
      previous = found
    } else if (input.base !== undefined || can?.view)
      throw new HTTPError({ status: can?.view ? 403 : 404, statusText: "You can't edit this drop." })
  }
  const own = previous?.raw ?? previous
  const mergedLinks = input.live?.links?.length ? addedResources(own ?? null, input.live.links) : undefined
  const folder = previous ? null : (input.folder ?? null)
  const parentId = attachment?.id ?? previous?.parentId ?? folder?.id ?? null
  const ownerId =
    attachment?.ownerId ?? previous?.ownerId ?? (folder && !folder.teamFolder ? folder.ownerId : who.userId)
  if (file.size > MAX_FILE_BYTES) requireFileSize(file, await ownerFileBytes(who, ownerId))
  if (input.actions && kind !== "html") throw new HTTPError({ status: 400, message: ONLY_HTML_ACTIONS })
  if (input.actions && new Set(input.actions.map(({ id }) => id)).size < input.actions.length)
    throw new HTTPError({ status: 400, message: "Give each action an id of its own." })
  if (input.actions && (who.role !== "admin" || who.userId !== ownerId))
    throw new HTTPError({ status: 403, message: "Only an admin declares actions, on a drop they own." })
  const life = parentId
    ? lifetimeFields(who, {}, attachment ?? own ?? folder, event)
    : lifetimeFields(who, input, own, event)
  await requireKeepSlot(ownerId, life, own?.lifetime === "keep", !parentId)
  const labelled = previous || attachment ? undefined : await (input.labeler ?? labeler(undefined))(ownerId)
  const mode = modeFor(previous ?? folder, event)
  const share: Share = attachment
    ? "private"
    : own && input.share === undefined
      ? own.share
      : shareFor(input.share, { kind, team: mode === "team", nested: !!folder }, event)

  const markdown = kind === "markdown" && text !== undefined ? await import("../markdown-document") : undefined
  const { problems: warnings = [], document } =
    markdown && text !== undefined ? await markdown.requirePublishableMarkdown(text, event) : {}
  const asked =
    markdown && text !== undefined ? await docPolls(text, await markdown.docQuestionIds(text, document)) : undefined
  if (asked && input.decisions)
    throw new HTTPError({
      status: 400,
      message: "This doc asks its questions with ::poll blocks in its body. Leave out decisions.",
    })
  if (who.actorKind === "agent" && (previous?.kind === "markdown" || kind === "markdown"))
    await requireHumanTexts(
      previous?.kind === "markdown" ? previous.blobKey : null,
      kind === "markdown" ? text : undefined,
      event,
    )
  const decisions = asked ?? input.decisions
  const squash =
    input.live?.editorCount === 1 &&
    own?.publishToken &&
    liveRoom(own.publishToken) === input.live.documentId &&
    own.publisherId === who.userId &&
    Date.now() - own.createdAt < LIVE_VERSION_MS &&
    (await approvalOf(own.id, who))?.version !== own.version
      ? own
      : null
  return withDropQuota(
    ownerId,
    {
      drops: previous || attachment ? 0 : 1,
      bytes: Math.max(0, input.bytes.byteLength - (squash?.size ?? 0)),
      writes: squash ? 0 : 1,
      targetId: previous?.id,
    },
    event,
    async (quota) => {
      const key = `${crypto.randomUUID()}${extension}`
      const [storageError] = await blob.put(key, input.bytes, { contentType })
      if (storageError) {
        await deleteBlobKeys([key])
        throw storageFailure(storageError)
      }

      let parsedTitle: string | undefined
      let keptTitle: string | undefined
      let draftKeys: string[] = []
      try {
        if (kind === "markdown" && text) {
          const { renderMarkdownCached } = await import("../markdown-document")
          const rendered = await renderMarkdownCached(key, async () => text, event, document)
          parsedTitle = rendered.title
          const before = input.title?.trim() || previous?.kind !== "markdown" ? null : previous
          if (before?.blobKey) {
            const source = before.blobKey
            const heading = (await renderMarkdownCached(source, () => readText(source), event)).title
            if (heading !== "Untitled document" && heading.slice(0, 160) !== before.title) keptTitle = before.title
          }
          if (own && (event || input.live)) draftKeys = await referencedFileKeys(rendered.html, event?.url.origin)
        }
      } catch (error) {
        await deleteBlobKeys([key])
        throw error
      }
      const markdownTitle = parsedTitle === "Untitled document" ? undefined : parsedTitle
      const now = Date.now()
      const title = (
        input.title?.trim() ||
        keptTitle ||
        markdownTitle ||
        titleFromSource(text ?? "", kind, filename, previous?.title)
      ).slice(0, 160)
      const followsTitle =
        !input.slug && (previous ? previous.followsTitle || previous.slug === null : !!input.live || isUntitled(title))
      const named = followsTitle
        ? slugify(title)
        : (input.slug && slugify(input.slug)) || previous?.slug || slugify(title)
      const slug = named === previous?.slug ? named : await uniqueSlug(parentId, named, previous?.id)
      if (input.nameFromSlug) filename = `${slug || "doc"}${extension}`
      const agent = who.actorKind === "agent" || input.taskFolderId ? input.agent : null
      const row: DropRow = {
        id: previous?.id ?? newLink(),
        ownerId,
        kind,
        title,
        filename,
        blobKey: key,
        contentType,
        size: input.bytes.byteLength,
        version: squash?.version ?? (previous?.version ?? 0) + 1,
        slug,
        followsTitle,
        share,
        publicUntil: null,
        teamFolder: false,
        actorKind: who.actorKind,
        actorName: who.actorName,
        agent: agent ?? null,
        sessionPublisherId: agent?.session ? who.userId : null,
        publisherId: who.userId,
        createdAt: squash?.createdAt ?? now,
        updatedAt: now,
        placedAt: own?.placedAt ?? (await nextPlacedAt(folder?.id, now)),
        lastAccessedAt: now,
        ...publicationFields(who, input, previous),
        ...life,
        note: input.note?.trim() || null,
        trashedAt: null,
        trashReason: null,
        parentId,
        parentVersion: previous?.parentVersion ?? null,
        draftImage: Boolean(attachment),
        shareReview: isPublic(share) ? await shareReviewFor(ownerId, event) : null,
        quarantinedAt: own?.quarantinedAt ?? null,
        publishToken: input.live ? liveToken(input.live.documentId, Boolean(squash)) : null,
        teamId: null,
        siteUrl: null,
        resources: own?.resources ?? null,
        previewPulls: null,
        server: null,
        connectionApproval: null,
        role: own?.role ?? null,
        labelKey: own?.labelKey ?? labelled?.labelKey ?? null,
        labelNumber: own?.labelNumber ?? labelled?.labelNumber ?? null,
        decisions: decisions ?? null,
        decisionsRevisedAt: null,
        pageActions: input.actions ?? null,
        agentProject: null,
      }
      const { taskFolderId } = input
      try {
        const archive =
          own && !squash
            ? db.insert(dropVersions).select((qb) =>
                qb
                  .select({
                    dropId: drops.id,
                    version: drops.version,
                    kind: drops.kind,
                    title: drops.title,
                    filename: drops.filename,
                    blobKey: drops.blobKey,
                    contentType: drops.contentType,
                    size: drops.size,
                    note: drops.note,
                    actorKind: drops.actorKind,
                    actorName: drops.actorName,
                    agent: drops.agent,
                    publisherId: drops.publisherId,
                    decisions: drops.decisions,
                    pageActions: drops.pageActions,
                    createdAt: drops.createdAt,
                  })
                  .from(drops)
                  .where(and(eq(drops.id, own.id), eq(drops.version, own.version))),
              )
            : null
        const write = own
          ? [
              db
                .update(drops)
                .set({
                  ...row,
                  ...settingsAsked(own, row, input.title, input),
                  ownerFirstOpenedAt: undefined,
                  ownerLastOpenedAt: undefined,
                  parentId: undefined,
                  placedAt: undefined,
                  trashedAt: undefined,
                  trashReason: undefined,
                  quarantinedAt: undefined,
                  resources: mergedLinks,
                  role: undefined,
                  labelKey: undefined,
                  labelNumber: undefined,
                })
                .where(
                  and(
                    eq(drops.id, own.id),
                    eq(drops.version, own.version),
                    mergedLinks
                      ? own.resources
                        ? eq(drops.resources, own.resources)
                        : isNull(drops.resources)
                      : undefined,
                    own.blobKey ? eq(drops.blobKey, own.blobKey) : undefined,
                    squash
                      ? notExists(
                          db
                            .select({ id: dropApprovals.dropId })
                            .from(dropApprovals)
                            .where(and(eq(dropApprovals.dropId, own.id), eq(dropApprovals.version, own.version))),
                        )
                      : undefined,
                    taskFolderId
                      ? and(
                          eq(drops.parentId, taskFolderId),
                          eq(drops.ownerId, who.userId),
                          eq(drops.share, "private"),
                          isNull(drops.trashedAt),
                        )
                      : undefined,
                  ),
                ),
            ]
          : [db.insert(drops).values(row)]
        await quota.commit(
          [
            ...(archive ? [archive] : []),
            ...write,
            ...(input.undoneSuggestionId && row.blobKey
              ? [restoreCommentAnchors(row.id, row.version, row.blobKey)]
              : []),
            ...commentAnchorWrites(row.id, row.version, row.blobKey, input.live?.fields),
            ...(await publicationSession(who, row, who.agentKeyHash, agent?.harness)),
            ...(input.decisionKey
              ? [db.insert(dropDecisionKeys).values({ ownerId, key: input.decisionKey, dropId: row.id })]
              : []),
            ...chunkParameters(draftKeys, { reserved: 10 }).map((chunk) =>
              db
                .update(drops)
                .set({ draftImage: false })
                .where(and(eq(drops.parentId, row.id), eq(drops.draftImage, true), inArray(drops.blobKey, chunk))),
            ),
            ...textStatements(row, text),
            ...(text && TEXT_KINDS.has(kind) && (!previous || permissions(previous, who).manage)
              ? adoptAttachments(row, text)
              : []),
            ...(folder ? [touchFolder(folder.id, now)] : []),
            ...(input.acceptedSuggestion
              ? [
                  db
                    .delete(suggestionAcceptances)
                    .where(
                      and(
                        eq(suggestionAcceptances.threadId, input.acceptedSuggestion.id),
                        isNotNull(suggestionAcceptances.undoneVersion),
                      ),
                    ),
                  db.insert(suggestionAcceptances).values({
                    threadId: input.acceptedSuggestion.id,
                    dropId: row.id,
                    version: row.version,
                    threadUpdatedAt: input.acceptedSuggestion.updatedAt,
                  }),
                ]
              : []),
            ...(input.undoneSuggestionId
              ? [
                  db
                    .insert(suggestionAcceptances)
                    .values({
                      threadId: input.undoneSuggestionId,
                      dropId: row.id,
                      version: row.version - 1,
                      undoneVersion: row.version,
                    })
                    .onConflictDoUpdate({
                      target: suggestionAcceptances.threadId,
                      set: { undoneVersion: row.version },
                      setWhere: and(
                        isNull(suggestionAcceptances.undoneVersion),
                        eq(suggestionAcceptances.version, row.version - 1),
                      ),
                    }),
                ]
              : []),
          ],
          and(
            own
              ? exists(
                  db
                    .select({ id: drops.id })
                    .from(drops)
                    .where(and(eq(drops.id, row.id), eq(drops.blobKey, key))),
                )
              : attachment
                ? exists(
                    db
                      .select({ id: drops.id })
                      .from(drops)
                      .where(and(eq(drops.id, attachment.id), eq(drops.kind, "markdown"))),
                  )
                : sql`1`,
            taskFolderId
              ? sql`EXISTS (
              SELECT 1 FROM inbox_follows f JOIN drops folder ON folder.id = f.folder_id
              WHERE f.user_id = ${who.userId} AND f.queue = 1 AND folder.id = ${taskFolderId}
              AND folder.owner_id = f.user_id AND NOT EXISTS (
                SELECT 1 FROM drops WHERE id IN ${withAncestors(sql`${taskFolderId}`)}
                AND (share <> 'private' OR team_folder = 1 OR trashed_at IS NOT NULL)
              )
            )`
              : undefined,
            taskFolderId && own
              ? sql`NOT EXISTS (
              SELECT 1 FROM inbox_task_receipts r WHERE r.user_id = ${who.userId}
              AND r.drop_id = ${row.id} AND r.version = ${own.version}
              AND (r.done_by IS NOT NULL OR r.snoozed_until > ${now})
            )`
              : undefined,
            input.undoneSuggestionId
              ? exists(
                  db
                    .select({ id: suggestionAcceptances.threadId })
                    .from(suggestionAcceptances)
                    .where(
                      and(
                        eq(suggestionAcceptances.threadId, input.undoneSuggestionId),
                        eq(suggestionAcceptances.undoneVersion, row.version),
                      ),
                    ),
                )
              : undefined,
          ),
        )
      } catch (error) {
        if (quota.canDiscard()) await deleteBlobKeys([key])
        if (previous && /unique|constraint/i.test(String(error)))
          throw new HTTPError({
            status: 409,
            statusText: "This drop was published by someone else. Retry from the latest version.",
            cause: error,
          })
        throw error
      }
      if (squash?.blobKey) await queueBlobCleanup([squash.blobKey], now + 60_000)
      if (previous) {
        await readPublishedSettings(row)
        if (previous.kind === "markdown") await clearAgentDraft(row.id)
        await refreshLatest(row.id)
      }
      if (!attachment) await notifyQueues(event, row.parentId)
      logDrop(event, row, { change: "publish" })
      return Object.assign(row, { warnings })
    },
  )
}

function linkedText(files: (readonly [string, Uint8Array])[]) {
  const decoder = new TextDecoder()
  return Object.fromEntries(
    files.flatMap(([path, bytes]) => (/\.(html?|css|m?js)$/i.test(path) ? [[path, decoder.decode(bytes)]] : [])),
  )
}

export function cleanPath(path: string) {
  const clean = path
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/")
  if (!clean || clean.length > 300 || escapesFolder(clean))
    throw new HTTPError({ status: 400, message: `Invalid file path: ${path}` })
  return clean
}

export function escapesFolder(path: string) {
  let decoded = path
  for (let round = 0; round < 3; round++) {
    if (/%(?:2f|5c)/i.test(decoded)) return true
    let next = decoded
    try {
      next = decodeURIComponent(decoded)
    } catch {}
    if (next === decoded) break
    decoded = next
  }
  return decoded
    .replace(/\\/g, "/")
    .split("/")
    .some((part) => part === "." || part === "..")
}

export async function publishApp(
  who: Identity,
  input: LifetimeInput & {
    agent?: AgentMetadata
    base?: number
    id?: string
    name?: string
    slug?: string
    files: Record<string, string | Uint8Array<ArrayBuffer>>
    staged?: StagedApp
    archive?: ServerArchive & ({ body: Uint8Array } | { key: string; size: number })
    removes?: string[]
    replace?: boolean
    share?: Share
    folder?: DropRow
    decisions?: DropDecision[]
    labeler?: Labeler
  },
  event?: H3Event,
) {
  const entries = Object.entries(input.files ?? {}).map(([path, content]) => [cleanPath(path), content] as const)
  if (new Set(entries.map(([path]) => path)).size !== entries.length)
    throw new HTTPError({ status: 400, statusText: "An app cannot contain duplicate paths." })
  const removes = [...new Set((input.removes ?? []).map(cleanPath))]
  const clash = removes.filter((path) => entries.some(([sent]) => sent === path))
  if (clash.length)
    throw new HTTPError({
      status: 400,
      message: `removes and files both name ${clash.join(", ")}. Send a file to keep it, or name it in removes to delete it.`,
    })
  if (input.replace && removes.length)
    throw new HTTPError({ status: 400, statusText: "An archive replaces the whole app, so it takes no removes." })
  const encoder = new TextEncoder()
  const encoded = entries.map(
    ([path, content]) => [path, typeof content === "string" ? encoder.encode(content) : content] as const,
  )
  const archive = input.archive
  const staged = archive ? [] : (input.staged?.files ?? [])
  const sentSize =
    encoded.reduce((total, [, bytes]) => total + bytes.byteLength, 0) +
    staged.reduce((total, file) => total + file.size, 0)
  if (archive) checkAppSize(archive.files, archive.bytes, true)
  else checkAppSize(entries.length + staged.length, sentSize)
  if (input.id && !archive && !staged.length && !entries.length && !removes.length)
    throw new HTTPError({ status: 400, statusText: "Send the files that changed, or name files in removes." })

  await drainBlobCleanup()
  const now = Date.now()
  let row: DropRow | null = input.id ? await findDrop(input.id, event) : null
  if (input.id && (!row || row.kind !== "app")) throw new HTTPError({ status: 404, statusText: "No app with that id." })
  if (row?.expired && permissions(row, who).manage)
    throw new HTTPError({
      status: 409,
      statusText: "That app is in the Trash. Restore it first, or publish a new app.",
    })
  if (row && !permissions(row, who).edit) throw new HTTPError({ status: 403, statusText: "You can't edit this app." })
  if (row) requirePublishBase(row, who, input)
  const own = row?.raw ?? row
  const folder = row ? null : (input.folder ?? null)
  const parentId = row?.parentId ?? folder?.id ?? null
  const ownerId = row?.ownerId ?? (folder && !folder.teamFolder ? folder.ownerId : who.userId)
  const life = parentId ? lifetimeFields(who, {}, own ?? folder, event) : lifetimeFields(who, input, row, event)
  await requireKeepSlot(ownerId, life, row?.lifetime === "keep", !parentId)
  const labelled = row ? undefined : await (input.labeler ?? labeler(undefined))(ownerId)
  const note = input.note?.trim() || null
  const mode = modeFor(row ?? folder, event)
  const share =
    own && input.share === undefined
      ? own.share
      : shareFor(input.share, { kind: "app", team: mode === "team", nested: !!folder }, event)
  const shareReview = !isPublic(share)
    ? null
    : own && isPublic(own.share) && input.share === undefined
      ? (own.shareReview ?? null)
      : await shareReviewFor(ownerId, event)

  const id = row?.id ?? newLink()
  const prefix = `apps/${id}/${crypto.randomUUID()}`
  const archiveKey = archive && ("key" in archive ? archive.key : `${prefix}/archive`)
  const token = crypto.randomUUID()
  const old = row
    ? await db
        .select({ path: dropFiles.path, blobKey: dropFiles.blobKey, size: dropFiles.size })
        .from(dropFiles)
        .where(eq(dropFiles.dropId, id))
    : []
  const stale = removes.filter((path) => !old.some((file) => file.path === path))
  if (stale.length)
    throw new HTTPError({
      status: 400,
      message: `removes names ${stale.join(", ")}, which ${stale.length === 1 ? "isn't" : "aren't"} in ${row ? `v${row.version}` : "a new app"}. Nothing was published.`,
    })
  const oldFiles = new Map(old.map((file) => [file.path, file]))
  const sentFiles = await Promise.all(
    encoded.map(async ([path, bytes]) => {
      const tail = `/${hex(await sha256(bytes))}/${path}`
      const before = oldFiles.get(path)
      const reused =
        before?.size === bytes.byteLength && before.blobKey.startsWith(`apps/${id}/`) && before.blobKey.endsWith(tail)
      return { path, bytes, blobKey: reused ? before.blobKey : `${prefix}${tail}`, reused }
    }),
  )
  const sent = new Set(entries.map(([path]) => path))
  const kept =
    input.replace || archive ? [] : old.filter((file) => !removes.includes(file.path) && !sent.has(file.path))
  const paths = [...kept.map((file) => file.path), ...entries.map(([path]) => path), ...staged.map((file) => file.path)]
  if (!archive && !paths.includes("index.html"))
    throw new HTTPError({
      status: 400,
      statusText: row ? "That would leave the app without an index.html." : "An app needs an index.html.",
    })
  const size = archive
    ? "key" in archive
      ? archive.size
      : archive.body.byteLength
    : kept.reduce((total, file) => total + file.size, sentSize)
  if (kept.length) checkAppSize(paths.length, size)
  const oldSize = row?.blobKey ? row.size : old.reduce((total, file) => total + file.size, 0)
  const queue = sentFiles.filter((file) => !file.reused)
  return withDropQuota(
    ownerId,
    {
      drops: row ? 0 : 1,
      bytes: Math.max(0, size - oldSize),
      writes: archive ? 1 : queue.length + staged.filter((file) => !file.reused).length,
      targetId: row?.id,
      app: archive
        ? { files: archive.files, bytes: archive.bytes, server: true }
        : { files: paths.length, bytes: size },
    },
    event,
    async (quota) => {
      const stagedKeys: string[] = []
      try {
        let failed = false
        const put = async () => {
          for (let next = queue.shift(); next && !failed; next = queue.shift()) {
            stagedKeys.push(next.blobKey)
            try {
              const [error] = await blob.put(next.blobKey, next.bytes, { contentType: contentTypeOf(next.path) })
              if (error) throw storageFailure(error)
            } catch (error) {
              failed = true
              throw error
            }
          }
        }
        const puts = await Promise.allSettled(Array.from({ length: Math.min(6, queue.length) }, put))
        const rejected = puts.find((result) => result.status === "rejected")
        if (rejected) throw rejected.reason
        if (archiveKey && "body" in archive) {
          stagedKeys.push(archiveKey)
          const [error] = await blob.put(archiveKey, archive.body, { contentType: archive.contentType })
          if (error) throw storageFailure(error)
        }

        const name = input.name?.trim() || row?.title || "Untitled app"
        const named = (input.slug && slugify(input.slug)) || row?.slug || slugify(name)
        const slug = named === row?.slug ? named : await uniqueSlug(parentId, named, row?.id)
        const next: DropRow = {
          id,
          ownerId,
          kind: "app",
          title: name.slice(0, 160),
          filename: row?.filename ?? `${slug || "app"}/`,
          blobKey: archiveKey ?? null,
          contentType: archive?.contentType ?? null,
          size,
          version: (row?.version ?? 0) + 1,
          slug,
          shareReview,
          quarantinedAt: own?.quarantinedAt ?? null,
          share,
          publicUntil: null,
          followsTitle: false,
          teamFolder: false,
          actorKind: who.actorKind,
          actorName: who.actorName,
          agent: who.actorKind === "agent" ? (input.agent ?? null) : null,
          sessionPublisherId: who.actorKind === "agent" && input.agent?.session ? who.userId : null,
          publisherId: who.userId,
          createdAt: row?.createdAt ?? now,
          updatedAt: now,
          placedAt: row?.placedAt ?? (await nextPlacedAt(folder?.id, now)),
          publishToken: token,
          draftImage: false,
          teamId: null,
          lastAccessedAt: now,
          ...publicationFields(who, input, row),
          ...life,
          note,
          trashedAt: null,
          trashReason: null,
          parentId,
          parentVersion: null,
          siteUrl: null,
          resources: own?.resources ?? null,
          previewPulls: null,
          server: archive?.server ?? null,
          connectionApproval: null,
          role: own?.role ?? null,
          labelKey: own?.labelKey ?? labelled?.labelKey ?? null,
          labelNumber: own?.labelNumber ?? labelled?.labelNumber ?? null,
          decisions: input.decisions ?? null,
          decisionsRevisedAt: null,
          pageActions: null,
          agentProject: null,
        }
        const fileRows = [
          ...[...kept, ...staged].map((file) => ({
            dropId: id,
            path: file.path,
            blobKey: file.blobKey,
            size: file.size,
          })),
          ...sentFiles.map((file) => ({
            dropId: id,
            path: file.path,
            blobKey: file.blobKey,
            size: file.bytes.byteLength,
          })),
        ]
        const session = await publicationSession(who, next, who.agentKeyHash, next.agent?.harness)
        const consume = input.staged ? [consumeUpload(input.staged)] : []
        if (!row) {
          await quota.commit([
            ...consume,
            db.insert(drops).values(next),
            ...session,
            ...quota.fileInserts(fileRows),
            ...(folder ? [touchFolder(folder.id, now)] : []),
          ])
        } else {
          const update = db
            .update(drops)
            .set({
              blobKey: next.blobKey,
              contentType: next.contentType,
              server: next.server,
              connectionApproval: null,
              size,
              version: next.version,
              actorKind: next.actorKind,
              publicationActorKind: next.publicationActorKind,
              actorName: next.actorName,
              agent: next.agent,
              sessionPublisherId: next.sessionPublisherId,
              publisherId: next.publisherId,
              updatedAt: now,
              lastAccessedAt: now,
              publishToken: token,
              note,
              decisions: next.decisions,
              decisionsRevisedAt: null,
              ...settingsAsked(own ?? row, next, input.name, input),
            })
            .where(and(eq(drops.id, id), eq(drops.version, row.version)))
          const won = and(eq(drops.id, id), eq(drops.publishToken, token))
          const changed = new Map(fileRows.map((file) => [file.path, file]))
          const removed: string[] = []
          for (const file of old) {
            const nextFile = changed.get(file.path)
            if (nextFile?.blobKey === file.blobKey && nextFile.size === file.size) changed.delete(file.path)
            else removed.push(file.path)
          }
          const batches = removed.length === old.length ? [undefined] : chunkParameters(removed, { reserved: 3 })
          const deletes = batches.map((chunk) =>
            db
              .delete(dropFiles)
              .where(
                and(
                  eq(dropFiles.dropId, id),
                  chunk && inArray(dropFiles.path, chunk),
                  exists(db.select({ id: drops.id }).from(drops).where(won)),
                ),
              ),
          )
          const inserts = chunkParameters([...changed.values()], { per: 3, reserved: 2 }).map((chunk) =>
            db.insert(dropFiles).select(
              sql`SELECT ${drops.id}, v.column1, v.column2, v.column3
                FROM ${drops}, (VALUES ${sql.join(
                  chunk.map((file) => sql`(${file.path}, ${file.blobKey}, ${file.size})`),
                  sql`, `,
                )}) AS v
                WHERE ${won}`,
            ),
          )
          await quota.commit(
            [...consume, update, ...session, ...deletes, ...inserts],
            exists(db.select({ id: drops.id }).from(drops).where(won)),
          )
          const live = new Set(fileRows.map((file) => file.blobKey))
          await deleteBlobKeys([
            ...old.filter((file) => !live.has(file.blobKey)).map((file) => file.blobKey),
            ...(row.blobKey && row.blobKey !== archiveKey ? [row.blobKey] : []),
          ])
          await readPublishedSettings(next)
          await refreshLatest(next.id)
        }
        await notifyQueues(event, next.parentId)
        logDrop(event, next, { change: "publish" })
        return Object.assign(next, { warnings: appLinkIssues(linkedText(encoded), paths), paths })
      } catch (error) {
        if (quota.canDiscard()) await deleteBlobKeys(stagedKeys)
        if (row && !v.is(Unavailable, error) && /unique|constraint/i.test(String(error)))
          throw new HTTPError({
            status: 409,
            statusText: "This app was published by someone else. Retry from the latest version.",
            cause: error,
          })
        throw error
      }
    },
  )
}
