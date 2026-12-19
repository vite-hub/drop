import { awaitsAgent, commentPrompt, feedbackPrompt, waitingForAnswer } from "#shared/feedback"
import { agentMetadata, type AgentMetadata } from "#shared/agent"
import { writtenBy } from "#shared/agents"
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, type SQL, sql, like } from "drizzle-orm"
import { defineHandler, type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { hex, sha256 } from "#shared/utils/bytes"
import { textValue } from "#shared/utils/text"
import { blob, detectContentType } from "vite-hub/blob"
import { commentsSchema } from "vite-hub/comments/database"
import type { CommentContext } from "vite-hub/comments"
import { parseBuildMeta } from "@vite-hub/forge/build"
import { db } from "vite-hub/database"
import { useServerEnv } from "vite-hub/env"
import { seal as sealValue, unseal as unsealValue } from "vite-hub/env/server"
import { newLink, slugify } from "#shared/links"
import {
  isSitePattern,
  previewOrigin,
  previewPullsProblem,
  reviewQuery,
  SITE_ADDRESS_RULE,
  siteAddress,
  siteAddressesFor,
  siteHost,
  siteMatches,
  sitePageUrl,
} from "#shared/review"
import { appRole } from "#shared/roles"
import { MAX_FILE_BYTES, type ReviewCommentInput, ReviewCommentSchema } from "#shared/schemas"
import type { CommentAttachment, DropDecision, PreviewPulls, ReviewThread, SiteReviewItem } from "#shared/types"
import { labeler, type Labeler } from "./labels"
import { isPublic, type Share } from "#shared/share"
import { drops, reviewSubmissions, user } from "../databases/default/index"
import { checkCommentFields } from "./comment-fields"
import { type CommentImage, imageDrop, imagesOf, readForm, withImages } from "./comment-images"
import {
  actorOf,
  commentAttribution,
  addThread,
  authorOf,
  type DropThread,
  type ThreadSelection,
  findThread,
  type Reader,
  readerOf,
  commentSessionsFor,
  removeThread,
  siteCommentList,
  threadsFor,
  toComment,
} from "./comments"
import { guestIdOf } from "./guests"
import { siteCoversDrop } from "./content-origin"
import { isExpired, expiryPolicy, renewDrop } from "./expiry"
import { createFolder } from "./folders"
import {
  currentReview,
  deleteDrop,
  type DropRow,
  findDrop,
  findDropByRef,
  type LifetimeInput,
  lifetimeFields,
  publicationFields,
  permissions,
  storageFailure,
} from "./drops"
import type { Identity } from "./identity"
import { notifyQueues } from "./inbox-notices"
import { background, logDrop } from "./logs"
import { isMember, membersOnly } from "./members"
import { teamsOf } from "./teams"
import { DropQuotaError, requireKeepSlot, withDropQuota } from "./quotas"
import { modeFor, shareFor } from "./share"
import { shareReviewFor } from "./trust"
import { nextPlacedAt, resolveNode, touchFolder, uniqueSlug, walkUp, withAncestors } from "./nodes"
import { liveNotesGrant } from "./oauth-resources"
import { issuePageReviewToken, verifyReviewToken } from "./review-tokens"
import { findableBy } from "./related"

// Sealed review tokens are read only so the ones minted before the OAuth review tokens keep working. Drop stopped
// minting them; a page's lived REVIEW_TOKEN_HOURS and the extension's NOTES_TOKEN_SECONDS, and pages and the extension
// treat the token as opaque, so nothing depends on the format. Once this has been deployed for 12 hours, remove the
// sealed branch of readReviewToken, the `guestIdOf(token)` fallback in reviewSession, and this schema's `x` and `grant`.
const ReviewClaims = v.object({
  d: v.string(),
  u: v.nullable(v.string()),
  n: v.string(),
  o: v.string(),
  e: v.number(),
  g: v.optional(v.pipe(v.string(), v.startsWith("guest:"), v.maxLength(80))),
  x: v.optional(v.literal(1)),
  a: v.optional(v.literal(1)),
  grant: v.optional(v.string()),
})
export type ReviewClaims = v.InferOutput<typeof ReviewClaims>

const Choice = v.object({ c: v.string(), o: v.string(), u: v.nullable(v.string()), e: v.number() })
type Choice = v.InferOutput<typeof Choice>

const encoder = new TextEncoder()

function authSecret(event?: H3Event) {
  const secret = useServerEnv(event).auth?.secret?.unseal()
  if (!secret)
    throw new HTTPError({ status: 503, statusText: "Site review needs the auth secret (BETTER_AUTH_SECRET)." })
  return secret
}

export async function keyedName(event: H3Event | undefined, purpose: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    await sha256(encoder.encode(`${purpose}:${authSecret(event)}`)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)))
  return hex(mac.subarray(0, 16))
}

type SealPurpose =
  | "token"
  | "review-drop"
  | "choice"
  | "doc"
  | "folder-doc"
  | "upload"
  | "image"
  | "app-files"
  | "gateway"
  | "presence"
  | "watch"
  | "github"
  | "review-image"
  | "tour"
  | "webhook"

const sealRoot = async (event: H3Event | undefined) =>
  hex(await sha256(encoder.encode(`review-token:${authSecret(event)}`)))

export async function seal(event: H3Event | undefined, purpose: SealPurpose, value: Readonly<Record<string, unknown>>) {
  return sealValue(`drop:${purpose}`, value, { secret: await sealRoot(event) })
}

export async function unseal<T extends v.GenericSchema>(
  event: H3Event | undefined,
  purpose: SealPurpose,
  schema: T,
  text: string,
  maxLength = 3072,
): Promise<v.InferOutput<T> | null> {
  if (text.length > maxLength) return null
  const [error, value] = await unsealValue(`drop:${purpose}`, text, { schema, secret: await sealRoot(event) })
  return error ? null : value
}

const ReviewDrop = v.object({ d: v.string() })

type PageReview = Pick<ReviewClaims, "d" | "n" | "o" | "a"> & ({ u: string; g?: undefined } | { u: null; g: string })

/**
 * A page's review token, for a person or an anonymous guest. The page can read a JWT, so the drop it opens is sealed
 * inside it, as the drop of a site choice is.
 */
export async function signReviewToken(event: H3Event, claims: PageReview) {
  const { d, n, o, a } = claims
  const review = { d: await seal(event, "review-drop", { d }), n, o, ...(a ? { a } : {}) }
  return claims.u === null
    ? issuePageReviewToken(event, { userId: claims.g, review: { ...review, g: 1 } })
    : issuePageReviewToken(event, { userId: claims.u, review })
}

const isJwt = (token: string) => /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(token)

async function oauthReviewClaims(event: H3Event, token: string): Promise<ReviewClaims | null> {
  const verified = await verifyReviewToken(event, token)
  if (!verified) return null
  const { sub, e, extension, review } = verified
  const { g, d, ...rest } = review
  if (extension) return { ...rest, d, u: sub, e, x: 1 }
  const drop = await unseal(event, "review-drop", ReviewDrop, d)
  return drop && { ...rest, d: drop.d, ...(g ? { u: null, g: sub } : { u: sub }), e }
}

export async function readReviewToken(event: H3Event, token: string, now = Date.now()): Promise<ReviewClaims | null> {
  const claims = isJwt(token)
    ? await oauthReviewClaims(event, token)
    : await unseal(event, "token", ReviewClaims, token)
  if (!claims || claims.e <= now) return null
  if (claims.x && !(await activeReviewGrant(event, claims, now))) return null
  return claims
}

export async function activeReviewGrant(event: H3Event, claims: Pick<ReviewClaims, "u" | "grant">, now: number) {
  return Boolean(claims.u && claims.grant && (await liveNotesGrant(event, claims.u, { grant: claims.grant }, now)))
}

export const sealChoice = (
  event: H3Event,
  site: Pick<DropRow, "id">,
  origin: string,
  who: Identity | null,
  now = Date.now(),
) => seal(event, "choice", { c: site.id, o: origin, u: who?.userId ?? null, e: now + 600_000 } satisfies Choice)

export async function openChoice(event: H3Event, text: string, origin: string, who: Identity | null, now = Date.now()) {
  const choice = await unseal(event, "choice", Choice, text)
  return choice && choice.o === origin && choice.u === (who?.userId ?? null) && choice.e > now ? choice.c : null
}

function sitesCovering(origin: string) {
  const addresses = siteAddressesFor(origin)
  return addresses.length
    ? and(
        eq(drops.kind, "site"),
        inArray(drops.siteUrl, addresses),
        isNull(drops.trashedAt),
        isNull(drops.quarantinedAt),
        isNull(drops.role),
      )
    : null
}

export async function discoverableReviews(sites: DropRow[], who: Identity | null, event?: H3Event) {
  const links = sites.filter((site) => site.share === "public")
  const known = new Set(who ? await findableBy(who, links, event) : [])
  return sites.filter((site) => site.share !== "public" || known.has(site))
}

export async function sitesFor(
  origin: string,
  who: Identity | null,
  event?: H3Event,
  access: "view" | "comment" = "comment",
) {
  const where = event && siteCoversDrop(event, origin) ? null : sitesCovering(origin)
  if (!where) return []
  const limit = 50
  const pageSize = 500
  const days = expiryPolicy(event).days
  const found: { site: DropRow; owner: string }[] = []
  const reach =
    who?.role === "admin"
      ? undefined
      : or(who ? eq(drops.ownerId, who.userId) : undefined, ne(drops.share, "private"), isNotNull(drops.parentId))
  let after: { id: string; updatedAt: number } | undefined
  while (found.length < limit) {
    const cursor: SQL | undefined = after
      ? or(lt(drops.updatedAt, after.updatedAt), and(eq(drops.updatedAt, after.updatedAt), gt(drops.id, after.id)))
      : undefined
    const page = db.$with("review_candidates").as(
      db
        .select({ id: drops.id })
        .from(drops)
        .where(and(where, reach, cursor))
        .orderBy(desc(drops.updatedAt), asc(drops.id))
        .limit(pageSize),
    )
    const rows = await db
      .with(page)
      .select({ drop: drops, owner: user, candidateId: page.id })
      .from(drops)
      .leftJoin(page, eq(page.id, drops.id))
      .leftJoin(user, eq(user.id, drops.ownerId))
      .where(inArray(drops.id, withAncestors(sql`select id from ${page}`)))
      .orderBy(desc(drops.updatedAt), asc(drops.id))
    const candidates = rows.filter((row) => row.candidateId !== null)
    const ancestors = walkUp(
      candidates.map(({ drop }) => drop),
      new Map(rows.map(({ drop }) => [drop.id, drop])),
    )
    const reviews: DropRow[] = []
    for (const { drop, owner } of candidates) {
      if (!drop.siteUrl || !siteMatches(drop.siteUrl, origin)) continue
      const site = await currentReview(
        {
          ...resolveNode(drop, ancestors.get(drop.id) ?? [], days),
          ownerBanned: !owner || Boolean(owner.banned),
          ...(owner ? { ownerProfile: { name: owner.name, image: owner.image } } : {}),
        },
        owner,
        event,
      )
      if (permissions(site, who)[access]) reviews.push(site)
    }
    for (const site of await discoverableReviews(reviews, who, event)) {
      found.push({ site, owner: site.ownerProfile?.name ?? "" })
      if (found.length === limit) return found
    }
    if (candidates.length < pageSize) break
    after = candidates.at(-1)?.drop
  }
  return found
}

async function siteForPage(address: string, who: Identity, event: H3Event) {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  const [found] = await sitesFor(url.origin, who, event, "view")
  return found ? { site: found.site, page: reviewPage(found.site, url.origin, url.pathname) } : null
}

export async function findDropOrSite(ref: string, who: Identity, event: H3Event) {
  const drop = await findDropByRef(ref, event)
  if (drop) return { drop, page: null }
  const found = await siteForPage(ref, who, event)
  return { drop: found?.site ?? null, page: found?.page ?? null }
}

export const originOf = (page: string) => /^https?:\/\/[^/]+/.exec(page)?.[0] ?? page

export const mayResolveSite = (site: DropRow, who: Identity | null, wrote: boolean) =>
  wrote || permissions(site, who).manage || (who !== null && permissions(site, who).comment)

async function covered(origin: string) {
  const where = sitesCovering(origin)
  return Boolean(where && (await db.select({ id: drops.id }).from(drops).where(where).limit(1)).length)
}

export function openable(site: DropRow, who: Identity | null) {
  const grants = (site.grants ?? [{ share: site.share }]).filter((grant) => !isPublic(grant.share))
  return permissions({ ...site, grants }, who).view
}

const DocHandle = v.object({ d: v.string(), e: v.number() })
const FolderDocHandle = v.object({ ...DocHandle.entries, u: v.string(), f: v.optional(v.string()) })

export const sealFolderDoc = (event: H3Event, id: string, who: Identity, until: number, inFolder?: string) =>
  seal(event, "folder-doc", {
    d: id,
    e: until,
    u: who.userId,
    ...(inFolder ? { f: inFolder } : {}),
  } satisfies v.InferOutput<typeof FolderDocHandle>)

export async function openDoc(event: H3Event, handle: string, who: Identity, now = Date.now()) {
  const claims = await unseal(event, "doc", DocHandle, handle)
  if (claims) {
    const doc = claims.e > now ? await findDrop(claims.d, event) : null
    return doc && (await findableBy(who, [doc], event)).length ? { doc } : null
  }
  const folder = await unseal(event, "folder-doc", FolderDocHandle, handle)
  const doc = folder && folder.e > now && folder.u === who.userId ? await findDrop(folder.d, event) : null
  return doc && permissions(doc, who).view ? { doc, in: folder?.f } : null
}

export async function reviewer(claims: Pick<ReviewClaims, "u">): Promise<Identity | null | false> {
  if (!claims.u) return membersOnly() ? false : null
  const [row] = await db.select().from(user).where(eq(user.id, claims.u)).limit(1)
  if (!row || row.banned || row.isAnonymous) return false
  const [member, teams] = await Promise.all([isMember(row.id), teamsOf(row.id)])
  if (!member) return false
  return {
    userId: row.id,
    name: row.name,
    email: row.email,
    image: row.image ?? null,
    role: appRole(row.role),
    actorKind: "browser",
    actorName: row.name,
    teams,
  }
}

export async function reviewSession(event: H3Event) {
  const origin = event.req.headers.get("origin") ?? ""
  event.res.headers.set("Vary", "Origin")
  event.res.headers.set("Cache-Control", "no-store")
  const token = event.req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1]
  const claims = token ? await readReviewToken(event, token) : null
  const extension = claims?.x === 1
  const site = claims && (extension || claims.o === origin) ? await findDrop(claims.d, event) : null
  if (claims && site?.kind === "site" && site.siteUrl && siteMatches(site.siteUrl, claims.o)) {
    if (!extension) event.res.headers.set("Access-Control-Allow-Origin", origin)
    const who = await reviewer(claims)
    const guest = who || !token ? null : (claims.g ?? (await guestIdOf(token)))
    if (who !== false && permissions(site, who).comment) return { site, claims, who, guest }
  } else if (!extension && (await covered(origin))) event.res.headers.set("Access-Control-Allow-Origin", origin)
  throw new HTTPError({ status: 401, statusText: "Your review session ended. Connect again to comment." })
}

export function reviewTiming(event: H3Event) {
  const start = performance.now()
  let last = start
  const steps: string[] = []
  return {
    step(name: string) {
      const now = performance.now()
      steps.push(`${name};dur=${(now - last).toFixed(1)}`)
      last = now
    },
    send() {
      steps.push(`total;dur=${(performance.now() - start).toFixed(1)}`)
      event.res.headers.set("Server-Timing", steps.join(", "))
      const origin = event.res.headers.get("access-control-allow-origin")
      if (!origin) return
      event.res.headers.set("Access-Control-Expose-Headers", "Server-Timing")
      event.res.headers.set("Timing-Allow-Origin", origin)
    },
  }
}

export async function reviewPreflight(event: H3Event) {
  const origin = event.req.headers.get("origin") ?? ""
  if (!(await covered(origin))) throw new HTTPError({ status: 404, statusText: "No site review here." })
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  })
}

export const reviewPage = (site: Pick<DropRow, "siteUrl">, origin: string, page: string) =>
  site.siteUrl && isSitePattern(site.siteUrl) ? `${origin}${page}` : page

export function reviewApi(handler: (event: H3Event<any>) => Promise<unknown> | unknown) {
  return defineHandler(async (event) => {
    try {
      return await handler(event)
    } catch (error) {
      if (!HTTPError.isError(error)) throw error
      const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
      for (const name of ["access-control-allow-origin", "vary"]) {
        const value = event.res.headers.get(name)
        if (value) headers.set(name, value)
      }
      if (error.status === 429) {
        const retryAfter = error.headers?.get("retry-after")
        if (retryAfter) {
          headers.set("Retry-After", retryAfter)
          if (headers.has("Access-Control-Allow-Origin")) headers.set("Access-Control-Expose-Headers", "Retry-After")
        }
      }
      const body =
        error instanceof DropQuotaError
          ? error.quotaBody
          : { message: error.status === 429 ? error.message : error.statusText || error.message }
      return new Response(JSON.stringify(body), { status: error.status, headers })
    }
  })
}

const SITE_REVIEWS_SLUG = /^site-reviews(-\d+)?$/

async function siteReviewsFolder(who: Identity, event?: H3Event) {
  const now = Date.now()
  const { days } = expiryPolicy(event)
  const folders = await db
    .select()
    .from(drops)
    .where(
      and(
        eq(drops.ownerId, who.userId),
        eq(drops.kind, "folder"),
        eq(drops.teamFolder, false),
        isNull(drops.parentId),
        isNull(drops.trashedAt),
        isNull(drops.quarantinedAt),
      ),
    )
    .orderBy(desc(drops.createdAt))
  const folder = folders.find((row) => SITE_REVIEWS_SLUG.test(row.slug ?? "") && !isExpired(row, now, days))
  if (!folder)
    return createFolder(
      who,
      {
        title: "Site reviews",
        slug: "site-reviews",
        note: "Site reviews made without a folder land here.",
        share: modeFor(null, event) === "team" ? "team" : "private",
      },
      event,
    )
  await renewDrop(folder, now)
  return folder
}

export const PreviewPullsInput = v.pipe(
  v.object({
    repo: v.pipe(
      v.string(),
      v.maxLength(200),
      v.description("The GitHub repository the previews are built from, as owner/name, like acme/app."),
    ),
    label: v.pipe(
      v.string(),
      v.maxLength(63),
      v.description(
        "The preview's label in place of * or **, with {number} where the pull request number sits, like pr{number}-demo for https://pr1234-demo.preview.example.com under https://*.preview.example.com, or pr{number}-demo.preview under https://**.example.com.",
      ),
    ),
  }),
  v.description(
    "Pattern sites only: the pull request each preview belongs to, so a reader on a preview can send their comments there to that pull request as a GitHub review. Only the number comes from the address.",
  ),
)

export function checkedPreviewPulls(siteUrl: string, input: PreviewPulls) {
  const problem = previewPullsProblem(siteUrl, input)
  if (problem) throw new HTTPError({ status: 400, message: problem })
  return input
}

export async function savePreviewPulls(site: Pick<DropRow, "id">, previewPulls: PreviewPulls | null) {
  await db.update(drops).set({ previewPulls }).where(eq(drops.id, site.id))
}

export async function createSiteDrop(
  who: Identity,
  input: LifetimeInput & {
    agent?: AgentMetadata
    url: string
    previewPulls?: PreviewPulls
    title?: string
    slug?: string
    share?: Share
    folder?: DropRow
    role?: "notes"
    decisions?: DropDecision[]
    labeler?: Labeler
  },
  event?: H3Event,
) {
  const siteUrl = siteAddress(input.url)
  if (!siteUrl) throw new HTTPError({ status: 400, statusText: `That address can't be reviewed. ${SITE_ADDRESS_RULE}` })
  const previewPulls = input.previewPulls ? checkedPreviewPulls(siteUrl, input.previewPulls) : null
  if (event && !isSitePattern(siteUrl) && siteCoversDrop(event, siteUrl))
    throw new HTTPError({
      status: 400,
      statusText: "That address is Drop itself or where it shows drops, which can't be a site to review.",
    })
  const folder =
    input.folder ?? (!input.lifetime || input.lifetime === "review" ? await siteReviewsFolder(who, event) : null)
  const ownerId = folder && !folder.teamFolder ? folder.ownerId : who.userId
  const life = folder ? lifetimeFields(who, {}, folder, event) : lifetimeFields(who, input, null, event)
  await requireKeepSlot(ownerId, life, false, !folder)
  const labelled = input.role ? undefined : await (input.labeler ?? labeler(undefined))(ownerId)
  const mode = modeFor(folder, event)
  const share = input.role
    ? "private"
    : shareFor(input.share, { kind: "site", team: mode === "team", nested: !!input.folder }, event)
  return withDropQuota(ownerId, { drops: 1, bytes: 0, writes: 0 }, event, async (quota) => {
    const now = Date.now()
    const host = siteHost(siteUrl)
    const title = (input.title?.trim() || host).slice(0, 160)
    const row: DropRow = {
      id: newLink(),
      ownerId,
      kind: "site",
      title,
      filename: host,
      blobKey: null,
      contentType: null,
      size: 0,
      version: 1,
      slug: await uniqueSlug(folder?.id ?? null, (input.slug && slugify(input.slug)) || slugify(title)),
      share,
      publicUntil: null,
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
      siteUrl,
      publishToken: null,
      draftImage: false,
      teamId: null,
      resources: null,
      previewPulls,
      server: null,
      connectionApproval: null,
      role: input.role ?? null,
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

type ScreenshotImage = { bytes: Uint8Array; contentType: "image/png" | "image/jpeg" | "image/webp" }
export type Screenshot = ScreenshotImage & { marked?: ScreenshotImage }

const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const

function screenshotType(bytes: Uint8Array): Screenshot["contentType"] | null {
  const type = detectContentType(bytes)
  return type === "image/png" || type === "image/jpeg" || type === "image/webp" ? type : null
}

export async function readReviewComment(
  event: H3Event,
): Promise<{ input: ReviewCommentInput; shot: Screenshot | null; images: CommentImage[] }> {
  const form = await readForm(event)
  const data = form.get("data")
  let input: ReviewCommentInput
  try {
    input = v.parse(ReviewCommentSchema, JSON.parse(textValue(data) ?? ""))
  } catch (error) {
    throw new HTTPError({ status: 400, statusText: v.isValiError(error) ? error.message : "The comment is missing." })
  }

  const images = await imagesOf(form)
  const file = form.get("screenshot")
  if (file === null) return { input, shot: null, images }
  if (input.kind === "page") throw new HTTPError({ status: 400, statusText: "A page comment has no screenshot." })
  const shot = await screenshotOf(file)
  const marked = form.get("marked")
  return { input, shot: marked === null ? shot : { ...shot, marked: await screenshotOf(marked) }, images }
}

async function screenshotOf(file: FormDataEntryValue): Promise<ScreenshotImage> {
  if (!(file instanceof File)) throw new HTTPError({ status: 400, statusText: "The screenshot must be a file." })
  if (file.size > MAX_FILE_BYTES)
    throw new HTTPError({ status: 413, statusText: "The screenshot exceeds the 4 MiB limit." })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = screenshotType(bytes)
  if (!contentType)
    throw new HTTPError({ status: 400, statusText: "The screenshot must be a PNG, JPEG, or WebP image." })
  return { bytes, contentType }
}

export async function addReviewComment(
  site: DropRow,
  author: { who: Identity | null; name: string; guest: string | null },
  input: ReviewCommentInput,
  shot: Screenshot | null,
  origin: string,
  images: CommentImage[] = [],
): Promise<{ row: DropThread; attachments: CommentAttachment[] | null }> {
  if (input.requestId) {
    const existing = await submittedReview(site, input.requestId)
    if (existing) return { row: existing, attachments: null }
  }
  const values = actorOf(author.who, agentMetadata(input.agent))
    ? {}
    : await checkCommentFields(site, input.fields, origin)
  let created: Awaited<ReturnType<typeof insertReviewComment>> | undefined
  try {
    const { row, attachments } = await withImages(
      site,
      images,
      author.name,
      async (ids) => {
        created = await insertReviewComment(
          site,
          author,
          input,
          values,
          shot,
          origin,
          ids,
          Boolean(input.requestId && images.length),
        )
        return created
      },
      (added) => ({ commentId: added.messages[0]!.id, replyId: null }),
    )
    if (row.meta.requestPending) {
      const threads = commentsSchema.vitehubCommentThreads
      await db
        .update(threads)
        .set({ metadata: sql`json_remove(${threads.metadata}, '$.requestPending')` })
        .where(eq(threads.id, row.id))
    }
    return { row, attachments }
  } catch (error) {
    if (created) {
      const shotDrop = created.meta.dropId === site.id ? null : await findDrop(created.meta.dropId)
      await removeThread(created)
      if (shotDrop) await deleteDrop(shotDrop)
    }
    if (input.requestId) {
      const existing = await submittedReview(site, input.requestId)
      if (existing) return { row: existing, attachments: null }
    }
    throw error
  }
}

async function submittedReview(site: Pick<DropRow, "id">, requestId: string) {
  const [receipt] = await db
    .select({ threadId: reviewSubmissions.threadId })
    .from(reviewSubmissions)
    .where(and(eq(reviewSubmissions.scope, `site:${site.id}`), eq(reviewSubmissions.requestId, requestId)))
    .limit(1)
  const thread = receipt ? await findThread(receipt.threadId) : null
  if (thread?.meta.requestPending)
    throw new HTTPError({ status: 503, statusText: "The comment's images are still being stored. Try again shortly." })
  return thread
}

const MARKED_SCREENSHOT = "screenshot-marked"

function screenshotDrop(
  file: ScreenshotImage,
  key: string,
  name: string,
  where: string,
  { viewport }: Extract<ReviewCommentInput, { viewport: object }>,
) {
  return {
    key,
    contentType: file.contentType,
    size: file.bytes.byteLength,
    filename: `${name}.${EXTENSIONS[file.contentType]}`,
    title: `Screenshot of ${where}`,
    note: `${viewport.width}x${viewport.height} viewport`,
  }
}

function contextOf(input: ReviewCommentInput, origin: string): CommentContext | undefined {
  if (!input.environment) return
  const { buildMeta, ...environment } = input.environment
  const url = new URL(input.page, origin)
  const build = parseBuildMeta(buildMeta)
  return { url: url.origin + url.pathname, environment, ...(build ? { build } : {}) }
}

async function insertReviewComment(
  site: DropRow,
  author: { who: Identity | null; name: string; guest: string | null },
  input: ReviewCommentInput,
  values: Awaited<ReturnType<typeof checkCommentFields>>,
  shot: Screenshot | null,
  origin: string,
  attachments: string[],
  pending: boolean,
) {
  const now = Date.now()
  const thread = {
    body: input.body,
    values,
    context: contextOf(input, origin),
    author: authorOf(author.who, author.name, author.guest),
    ...commentAttribution(author.who, agentMetadata(input.agent)),
    attachments,
  }
  const fields = {
    ...(input.requestId ? { requestId: input.requestId } : {}),
    ...(pending ? { requestPending: true } : {}),
    page: reviewPage(site, origin, input.page),
    ...input.build,
  }
  if (input.kind === "page")
    return addThread(
      site,
      {
        ...thread,
        fields: {
          ...fields,
          kind: "page",
          selector: "",
          ox: 0,
          oy: 0,
          ow: 0,
          oh: 0,
          label: null,
          quote: null,
          elementX: null,
          elementY: null,
        },
      },
      siteCommentList(site),
    )
  const element = {
    ...fields,
    ox: input.ox,
    oy: input.oy,
    ow: input.ow,
    oh: input.oh,
    label: input.selector || null,
    quote: input.label || null,
    ...(input.imageKey ? { elementImageKey: input.imageKey } : {}),
    elementX: input.selector && input.spot ? input.spot.x : null,
    elementY: input.selector && input.spot ? input.spot.y : null,
  }
  const path = input.page.replace(/[?#].*$/, "") || "/"
  if (!shot)
    return addThread(
      site,
      { ...thread, fields: { ...element, kind: "area", selector: input.selector || "body" } },
      siteCommentList(site),
    )
  const files = shot.marked ? [shot, shot.marked] : [shot]
  const image = await withDropQuota(
    site.ownerId,
    { drops: 0, bytes: files.reduce((sum, file) => sum + file.bytes.byteLength, 0), writes: files.length },
    undefined,
    async (quota) => {
      const keys = files.map((file) => `${crypto.randomUUID()}.${EXTENSIONS[file.contentType]}`)
      try {
        for (const [index, file] of files.entries()) {
          const [storageError] = await blob.put(keys[index]!, file.bytes, { contentType: file.contentType })
          if (storageError) throw storageFailure(storageError)
        }
        const where = site.siteUrl && isSitePattern(site.siteUrl) ? new URL(origin).host + path : path
        const row = imageDrop(site, screenshotDrop(shot, keys[0]!, "screenshot", where, input), author.name, now)
        const marked = shot.marked
          ? [imageDrop(row, screenshotDrop(shot.marked, keys[1]!, MARKED_SCREENSHOT, where, input), author.name, now)]
          : []
        await quota.commit([db.insert(drops).values([row, ...marked])])
        return row
      } catch (error) {
        const [cleanupError] = await blob.delete(keys)
        if (cleanupError) background.error({ action: "review-screenshot-cleanup", error: cleanupError.message, keys })
        throw error
      }
    },
  )
  try {
    return await addThread(
      image,
      { ...thread, fields: { ...element, kind: "image", selector: "body > img" } },
      siteCommentList(site, true),
    )
  } catch (error) {
    await deleteDrop(image)
    throw error
  }
}

export async function siteItems(
  site: Pick<DropRow, "id" | "kind" | "parentId" | "version">,
  reader: Reader,
  origin: string,
  { selection, page }: { selection?: ThreadSelection; page?: string } = {},
): Promise<SiteReviewItem[]> {
  const ofSite = and(eq(drops.parentId, site.id), eq(drops.kind, "image"))
  const [{ threads, attachments }, shots, marked] = await Promise.all([
    threadsFor(site, selection),
    db.select({ id: drops.id, slug: drops.slug, blobKey: drops.blobKey }).from(drops).where(ofSite),
    db
      .select({ parentId: drops.parentId, blobKey: drops.blobKey })
      .from(drops)
      .where(
        and(
          inArray(drops.parentId, db.select({ id: drops.id }).from(drops).where(ofSite)),
          like(drops.filename, `${MARKED_SCREENSHOT}.%`),
        ),
      ),
  ])
  const byId = new Map(shots.map((shot) => [shot.id, shot]))
  const markedOf = new Map(marked.map((shot) => [shot.parentId, shot.blobKey]))
  const shown = threads
    .filter(({ meta }) => !meta.requestPending)
    .filter(({ meta }) => !page || meta.page === page || Boolean(meta.page?.startsWith(`${page}#`)))
    .sort((a, b) => b.createdAt - a.createdAt || b.n - a.n)
  const sessions = await commentSessionsFor(shown, reader)
  return shown.map((thread) => {
    const { meta } = thread
    const shot = byId.get(meta.dropId)
    const markedKey = markedOf.get(meta.dropId)
    return {
      ...(markedKey ? { markedScreenshot: new URL(`/f/${markedKey}`, origin).href } : {}),
      ...toComment(thread, reader, attachments, undefined, sessions),
      requestId: meta.requestId,
      elementImageKey: meta.elementImageKey,
      spot: spotOf(meta),
      screenshot: shot?.blobKey
        ? {
            id: shot.id,
            link: shot.id,
            slug: shot.slug ?? "screenshot",
            url: new URL(`/f/${shot.blobKey}`, origin).href,
          }
        : null,
    }
  })
}

const spotOf = (meta: DropThread["meta"]) =>
  meta.elementX !== null && meta.elementY !== null ? { x: meta.elementX, y: meta.elementY } : null

const reviewImages = (files: SiteReviewItem["attachments"]) => files.map(({ id, filename }) => ({ id, filename }))

type ReviewItem = Omit<SiteReviewItem, "screenshot"> & { screenshot: { id: string } | null }

export function reviewThreads(site: DropRow, who: Identity | null, items: SiteReviewItem[]): ReviewThread[] {
  const others = mayResolveSite(site, who, false)
  return items.map((item) => reviewThread(item, others, who !== null))
}

export function reviewThreadOf(
  site: DropRow,
  who: Identity | null,
  guest: string | null,
  thread: DropThread,
  attachments: CommentAttachment[],
): ReviewThread {
  const files = new Map(attachments.map((file) => [file.id, file]))
  const { meta } = thread
  return reviewThread(
    {
      ...toComment(thread, readerOf(who, guest), files),
      requestId: meta.requestId,
      elementImageKey: meta.elementImageKey,
      spot: spotOf(meta),
      screenshot: meta.dropId === site.id ? null : { id: meta.dropId },
    },
    mayResolveSite(site, who, false),
    who !== null,
  )
}

export async function waitingSiteItems(
  site: DropRow,
  reader: Reader,
  origin: string,
  preview: string,
  comment?: number,
) {
  const items = await siteItems(site, reader, origin, { selection: comment ?? "open" })
  const within = site.siteUrl && isSitePattern(site.siteUrl) ? `${preview}/` : null
  return items.filter((item) => (!within || item.page?.startsWith(within)) && awaitsAgent(item))
}

export async function sitePrompt(site: DropRow, who: Identity, link: string, preview: string, comment?: number) {
  const url = new URL(link)
  const items = await waitingSiteItems(site, readerOf(who, null), url.origin, preview, comment)
  const waiting = waitingForAnswer(items, { me: who.userId })
  if (!waiting.length) return null
  const selected = comment === undefined ? undefined : waiting[0]
  if (site.siteUrl) {
    const page = selected && sitePageUrl(site.siteUrl, selected.page)
    url.search = reviewQuery(site.siteUrl, page ?? new URL(preview), selected?.build).toString()
  }
  return selected ? commentPrompt(url.href, selected) : feedbackPrompt(url.href, waiting)
}

export function reviewPreview(siteUrl: string, url: URL) {
  const label = url.searchParams.get("preview")
  if (label === null || !isSitePattern(siteUrl)) return null
  const preview = previewOrigin(siteUrl, label)
  if (!preview) throw new HTTPError({ status: 400, message: "Invalid preview. Copy the review link again." })
  return preview
}

function reviewThread(item: ReviewItem, others: boolean, signedIn: boolean): ReviewThread {
  const participants = new Map<string, string>()
  const reviewAuthor = (message: ReviewItem | ReviewItem["replies"][number], messageId: string) => {
    const key = JSON.stringify([message.authorId, message.agent?.name])
    const participant = participants.get(key) ?? messageId
    participants.set(key, participant)
    return message.agent
      ? { participant, name: writtenBy(message), image: message.agent.image, agent: message.agent.name }
      : { participant, name: message.authorName, image: message.authorImage }
  }
  return {
    n: item.n,
    messageId: item.messageId,
    requestId: item.requestId,
    body: item.body,
    ...(item.fields ? { fields: item.fields } : {}),
    author: reviewAuthor(item, item.messageId),
    createdAt: item.createdAt,
    resolved: item.resolved,
    waiting: awaitsAgent(item),
    mine: item.mine,
    canResolve: others || (signedIn && item.mine),
    page: item.page,
    element: item.label ? { selector: item.label, imageKey: item.elementImageKey, label: item.quote } : null,
    spot: item.spot,
    box: { ox: item.ox, oy: item.oy, ow: item.ow, oh: item.oh },
    screenshot: item.screenshot?.id ?? null,
    ...(item.markedScreenshot ? { markedScreenshot: item.markedScreenshot } : {}),
    images: reviewImages(item.attachments),
    replies: item.replies.map((reply) => ({
      id: reply.id,
      author: reviewAuthor(reply, reply.id),
      body: reply.body,
      createdAt: reply.createdAt,
      images: reviewImages(reply.attachments),
    })),
  }
}

export async function reviewImage(site: Pick<DropRow, "id">, id: string) {
  const image = await findDrop(id)
  return image?.kind === "image" && image.parentId === site.id && image.blobKey ? image : null
}
