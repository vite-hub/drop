import { and, eq, inArray, isNull, or } from "drizzle-orm"
import { type DefaultTreeAdapterTypes, parseFragment } from "parse5"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { githubUser, ForgeApiError, type ForgeUserGrant, type GitHubProvider } from "vite-hub/forge"
import { useServerEnv } from "vite-hub/env"
import { dropPath } from "#shared/links"
import { pullRequestOf } from "#shared/resources"
import { previewPull } from "#shared/review"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"
import { isPublic } from "#shared/share"
import type { GitHubPull, GitHubReviewLink, PullDiff, PullDrop } from "#shared/types"
import { account, drops } from "../databases/default/index"
import { recentThreadsForDrops, threadsFor } from "./comments"
import { type DropRow, findDrop, findDrops, listFolder, permissions, readText, toSummary } from "./drops"
import { type Identity, requireIdentity } from "./identity"
import { resourcesOf } from "./resources"
import { seal, unseal } from "./review"

const PROVIDER = "github-app"
export const CALLBACK_PATH = "/api/github-review/callback"
export const REVIEW_EVENTS = ["APPROVE", "REQUEST_CHANGES", "COMMENT"] as const
export type ReviewEvent = (typeof REVIEW_EVENTS)[number]

const Review = v.object({
  user: v.nullable(v.object({ id: v.number() })),
  submitted_at: v.optional(v.nullable(v.string())),
  body: v.optional(v.nullable(v.string())),
})
export type GitHubReview = v.InferOutput<typeof Review>
const Commit = v.object({ sha: v.pipe(v.string(), v.regex(/^[\da-f]{40}$/i)) })
const PullRevision = v.object({
  base: v.object({ ...Commit.entries, repo: v.object({ private: v.boolean() }) }),
  head: Commit,
})
const Comparison = v.object({
  files: v.array(
    v.object({
      filename: v.string(),
      patch: v.optional(v.string()),
      status: v.optional(v.string()),
      previous_filename: v.optional(v.string()),
    }),
  ),
})

function reviewClient(event?: H3Event) {
  const env = useServerEnv(event).drop.githubReview
  const clientId = env?.clientId?.unseal()
  const clientSecret = env?.clientSecret?.unseal()
  if (clientId && clientSecret) return githubUser({ clientId, clientSecret, userAgent: "vitehub-drop" })
}

function pullRequests(github: GitHubProvider) {
  const get = async (path: string) => (await github.request("GET", path, { signal: AbortSignal.timeout(10_000) })).data
  return {
    async reviews(repo: string, number: number): Promise<GitHubReview[]> {
      const all: GitHubReview[] = []
      for (let page = 1; page <= 10; page++) {
        const data = await get(`/repos/${repo}/pulls/${number}/reviews?per_page=100&page=${page}`).catch(githubFailure)
        const parsed = v.parse(v.array(Review), data)
        all.push(...parsed)
        if (parsed.length < 100) break
      }
      return all
    },
    async pull(repo: string, number: number) {
      const { base, head } = v.parse(PullRevision, await get(`/repos/${repo}/pulls/${number}`))
      return { base: base.sha, head: head.sha, private: base.repo.private }
    },
    async comparison(repo: string, pull: { base: string; head: string }) {
      const { files } = v.parse(Comparison, await get(`/repos/${repo}/compare/${pull.base}...${pull.head}?per_page=1`))
      return { head: pull.head, files }
    },
    async review(
      repo: string,
      number: number,
      input: { event: ReviewEvent; body: string } & (
        | { commit_id: string; comments: LineComment[] }
        | { comments?: never }
      ),
    ) {
      try {
        const { data } = await github.request("POST", `/repos/${repo}/pulls/${number}/reviews`, {
          body: input,
          signal: AbortSignal.timeout(10_000),
        })
        return v.parse(v.object({ html_url: v.string() }), data).html_url
      } catch (error) {
        if (error instanceof ForgeApiError && error.status === 422 && input.comments?.length) return undefined
        return githubFailure(error)
      }
    },
  }
}

const GitHubError = v.object({
  message: v.optional(v.string()),
  errors: v.optional(v.array(v.union([v.string(), v.object({ message: v.optional(v.string()) })]))),
})

function githubFailure(error: unknown): never {
  if (!(error instanceof ForgeApiError)) throw error
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), GitHubError), error.body)
  const details = parsed.success
    ? [
        parsed.output.message,
        ...(parsed.output.errors ?? []).map((item) => (typeof item === "string" ? item : item.message)),
      ]
    : []
  throw reviewFailure(error.status, details.filter(Boolean).join(": "))
}

function requireGitHubReview(event: H3Event) {
  const user = reviewClient(event)
  if (!user) throw new HTTPError({ status: 404, statusText: "Not found" })
  return user
}

export async function requireReviewer(event: H3Event) {
  const github = requireGitHubReview(event)
  const who = await requireIdentity(event)
  if (who.role !== "admin") throw new HTTPError({ status: 404, statusText: "Not found" })
  return { github, who }
}

export function reviewFailure(status: number, message: string) {
  if (/own pull request/i.test(message))
    return new HTTPError({
      status: 422,
      statusText: "GitHub only allows comments on your own pull request. Pick Comment and send again.",
    })
  if (status === 401)
    return new HTTPError({ status: 409, statusText: "Connect GitHub again.", data: { connect: true } })
  if (status === 403 || status === 404)
    return new HTTPError({
      status: 403,
      statusText: "GitHub rejected the review. Check that the Drop GitHub App is installed on this repo.",
    })
  return new HTTPError({ status: 502, statusText: `GitHub refused the review${message ? `: ${message}` : "."}` })
}

type Target = Pick<GitHubPull, "repo" | "number">
type Pull = Target & { url: string; preview?: string }

const samePull = (left: Target, right: Target) =>
  left.number === right.number && left.repo.toLowerCase() === right.repo.toLowerCase()

const firstPull = (urls: (string | null | undefined)[]) => {
  for (const url of urls) {
    const pull = url ? pullRequestOf(url) : null
    if (pull && url) return { ...pull, url }
  }
  return null
}

const explicitPull = (row: DropRow) => firstPull(resourcesOf(row).map((resource) => resource.url))

const previewPullsOf = ({ kind, siteUrl, previewPulls }: DropRow) =>
  kind === "site" && siteUrl && previewPulls ? { siteUrl, previews: previewPulls } : null

export async function pullRequestFor(
  row: DropRow,
  who: Identity,
  event?: H3Event,
  preview?: string,
): Promise<Pull | null> {
  const own = explicitPull(row)
  if (own) return own
  const site = previewPullsOf(row)
  if (site) {
    const pull = preview ? previewPull(site.siteUrl, site.previews, preview) : null
    return pull && { ...pull, preview }
  }
  const folders = [...(row.kind === "folder" ? [row] : []), ...(row.ancestors ?? [])].filter(
    (node) => node.kind === "folder",
  )
  if (!folders.length) return null
  const candidates = await db
    .select({ id: drops.id })
    .from(drops)
    .where(
      and(
        eq(drops.kind, "link"),
        isNull(drops.trashedAt),
        inArray(
          drops.parentId,
          folders.map((folder) => folder.id),
        ),
      ),
    )
  const found = await findDrops(
    candidates.map(({ id }) => id),
    event,
  )
  const links = [...found.values()]
    .filter((link) => link.kind === "link" && !link.expired && !link.trashedAt && permissions(link, who).view)
    .sort((a, b) => a.createdAt - b.createdAt)
  for (const folder of folders) {
    const pull = firstPull(links.filter((link) => link.parentId === folder.id).map((link) => link.siteUrl))
    if (pull) return pull
  }
  return null
}

async function accountOf(userId: string) {
  const [row] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, PROVIDER)))
    .limit(1)
  return row
}

export async function githubReviewOf(row: DropRow, who: Identity | null, event?: H3Event) {
  if (
    !who ||
    who.role !== "admin" ||
    who.actorKind !== "browser" ||
    !reviewClient(event) ||
    !permissions(row, who).comment
  )
    return
  const pull = await pullRequestFor(row, who, event)
  const previews = previewPullsOf(row)?.previews
  const target = pull ? { url: pull.url, repo: pull.repo, number: pull.number } : previews && { previews }
  if (!target) return
  const link: GitHubReviewLink = { ...target, connected: false }
  link.connected = Boolean(await accountOf(who.userId))
  return link
}

const ImageTicket = v.object({ d: v.string() })
export const reviewImageTicket = (event: H3Event, dropId: string) => seal(event, "review-image", { d: dropId })
export async function openReviewImage(event: H3Event, ticket: string) {
  const image = await unseal(event, "review-image", ImageTicket, ticket)
  const row = image && (await findDrop(image.d, event))
  return row?.kind === "image" &&
    row.blobKey &&
    !row.trashedAt &&
    !row.expired &&
    COMMENT_IMAGE_TYPES.some((type) => type === row.contentType)
    ? row
    : null
}

const Sealed = v.object({ t: v.string() })
const sealToken = (event: H3Event, token: string) => seal(event, "github", { t: token })
const openToken = async (event: H3Event, text: string | null) =>
  text ? ((await unseal(event, "github", Sealed, text, 8192))?.t ?? null) : null

const State = v.object({ u: v.string(), d: v.string(), e: v.number() })

export const connectState = (event: H3Event, userId: string, dropId: string, now = Date.now()) =>
  seal(event, "github", { u: userId, d: dropId, e: now + 600_000 } satisfies v.InferOutput<typeof State>)

export async function openConnectState(event: H3Event, text: string, userId: string, now = Date.now()) {
  const state = await unseal(event, "github", State, text)
  return state && state.u === userId && state.e > now ? state.d : null
}

async function grantValues(event: H3Event, grant: ForgeUserGrant) {
  return {
    accountId: String(grant.id),
    accessToken: await sealToken(event, grant.token),
    refreshToken: grant.refreshToken ? await sealToken(event, grant.refreshToken) : null,
    accessTokenExpiresAt: grant.expiresAt ?? null,
    refreshTokenExpiresAt: grant.refreshTokenExpiresAt ?? null,
    updatedAt: new Date(),
  }
}

export async function saveGrant(event: H3Event, userId: string, grant: ForgeUserGrant) {
  const values = await grantValues(event, grant)
  await db.batch([
    db
      .delete(account)
      .where(
        and(eq(account.providerId, PROVIDER), or(eq(account.accountId, values.accountId), eq(account.userId, userId))),
      ),
    db.insert(account).values({ id: crypto.randomUUID(), providerId: PROVIDER, userId, ...values }),
  ])
}

const connectAgain = () => new HTTPError({ status: 409, statusText: "Connect GitHub first.", data: { connect: true } })

async function tokenFor(event: H3Event, userId: string, now = Date.now()) {
  const row = await accountOf(userId)
  if (!row) throw connectAgain()
  const fresh = !row.accessTokenExpiresAt || row.accessTokenExpiresAt.getTime() > now + 60_000
  const token = fresh ? await openToken(event, row.accessToken) : null
  if (token) return { token, id: Number(row.accountId) }
  const refreshToken = await openToken(event, row.refreshToken)
  if (!refreshToken || (row.refreshTokenExpiresAt && row.refreshTokenExpiresAt.getTime() <= now)) throw connectAgain()
  const [error, grant] = await requireGitHubReview(event).refresh({ refreshToken, signal: AbortSignal.timeout(10_000) })
  if (error) throw connectAgain()
  // Only a connection callback can transfer ownership. Reconnecting replaces the row.
  if (String(grant.id) !== row.accountId) throw connectAgain()
  const [updated] = await db
    .update(account)
    .set(await grantValues(event, grant))
    .where(and(eq(account.id, row.id), eq(account.userId, userId)))
    .returning({ id: account.id })
  if (!updated) throw connectAgain()
  return { token: grant.token, id: grant.id }
}

export async function githubFor(event: H3Event, userId: string) {
  const { token, id } = await tokenFor(event, userId)
  return { github: requireGitHubReview(event).provider({ token }), id }
}

export function lastReviewAt(reviews: GitHubReview[], githubId: number) {
  let last = 0
  for (const review of reviews) {
    if (review.user?.id !== githubId || !review.submitted_at) continue
    last = Math.max(last, Date.parse(review.submitted_at))
  }
  return last
}

interface DiffLine {
  path: string
  side: "LEFT" | "RIGHT"
  line: number
}
type LineComment = DiffLine & { body: string }
type DiffAnchor = DiffLine & { change: " " | "+" | "-"; text: string }

interface ReviewComment {
  n: number
  url: string
  text: string[]
  screenshots: string[]
  line?: DiffAnchor
}

export interface ReviewItem {
  title: string
  url: string
  comments: ReviewComment[]
}

type Element = DefaultTreeAdapterTypes.Element
type ParentNode = DefaultTreeAdapterTypes.ParentNode

const DIFF_ROW = /^#(cd-\d+xfile\d+) > div > table > tbody > tr(?::nth-of-type\((\d+)\))?(?: > |$)/

const attrOf = (element: Element, name: string) => element.attrs.find((attr) => attr.name === name)?.value
const hasClass = (element: Element, name: string) => attrOf(element, "class")?.split(" ").includes(name) ?? false
const childElements = (node: ParentNode) => node.childNodes.filter((child): child is Element => "tagName" in child)
const textOf = (node: ParentNode): string =>
  node.childNodes
    .map((child) =>
      "value" in child ? child.value : "childNodes" in child && child.nodeName !== "svg" ? textOf(child) : "",
    )
    .join("")

function findElement(node: ParentNode, match: (element: Element) => boolean): Element | undefined {
  for (const child of childElements(node)) {
    if (match(child)) return child
    const found = findElement(child, match)
    if (found) return found
  }
}

function diffLines(html: string, pull: Target) {
  const files = new Map<string, { path: string; rows: Element[] }>()
  const visit = (node: ParentNode, ours: boolean) => {
    for (const child of childElements(node)) {
      if (child.tagName === "details" && hasClass(child, "cd-pull")) {
        const ref = findElement(child, (el) => hasClass(el, "cd-pull-ref"))
        const href = ref && attrOf(ref, "href")
        const linked = href && URL.canParse(href) ? pullRequestOf(href) : null
        visit(child, !href || (linked !== null && samePull(linked, pull)))
      } else if (child.tagName === "details" && hasClass(child, "cd-pull-file")) {
        const id = attrOf(child, "id")
        const path = attrOf(child, "data-path")
        const tbody = findElement(child, (el) => el.tagName === "tbody")
        if (ours && id && path && tbody) files.set(id, { path, rows: childElements(tbody) })
      } else visit(child, ours)
    }
  }
  visit(parseFragment(html), false)
  return (selector: string): DiffAnchor | undefined => {
    const [, id, nth] = DIFF_ROW.exec(selector) ?? []
    const file = id ? files.get(id) : undefined
    const row = file?.rows[Number(nth ?? 1) - 1]
    if (!file || !row) return
    const change = hasClass(row, "cd-del") ? "-" : hasClass(row, "cd-add") ? "+" : hasClass(row, "cd-same") ? " " : null
    if (!change) return
    const side = change === "-" ? "LEFT" : "RIGHT"
    const line = Number(attrOf(row, side === "LEFT" ? "data-old" : "data-new"))
    const source = childElements(row).find((cell) => hasClass(cell, "cd-line"))
    return source && line > 0 ? { path: file.path, side, line, change, text: textOf(source) } : undefined
  }
}

function patchLines(patch: string) {
  const lines = new Map<string, string>()
  let old = 0
  let next = 0
  for (const row of patch.split("\n")) {
    if (row.startsWith("@@")) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row)
      old = Number(hunk?.[1] ?? 0)
      next = Number(hunk?.[2] ?? 0)
    } else if (row.startsWith("-")) {
      if (old > 0) lines.set(`-${old++}`, row.slice(1))
    } else if (row.startsWith("+") || row.startsWith(" ")) {
      if (next > 0) lines.set(`${row[0]}${next++}`, row.slice(1))
      if (row.startsWith(" ") && old > 0) old++
    }
  }
  return lines
}

function patchMatcher(files: v.InferOutput<typeof Comparison>["files"]) {
  const patches = new Map(files.map((file) => [file.filename, file.patch]))
  const indexed = new Map<string, Map<string, string>>()
  return ({ path, change, line, text }: DiffAnchor) => {
    const patch = patches.get(path)
    if (!patch) return false
    let lines = indexed.get(path)
    if (!lines) {
      lines = patchLines(patch)
      indexed.set(path, lines)
    }
    return lines.get(`${change}${line}`) === text
  }
}

export async function pullDiff(event: H3Event, row: DropRow, who: Identity, preview?: string): Promise<PullDiff> {
  const pull = await pullRequestFor(row, who, event, preview)
  if (!pull) throw new HTTPError({ status: 404, statusText: "This drop has no pull request." })
  const { token } = await tokenFor(event, who.userId)
  const github = pullRequests(requireGitHubReview(event).provider({ token }))
  const { files } = await github
    .pull(pull.repo, pull.number)
    .then((details) => github.comparison(pull.repo, details))
    .catch(githubFailure)
  const onRows =
    row.kind === "markdown" && row.blobKey
      ? (await threadsFor(row)).threads
          .filter((thread) => thread.version === row.version && DIFF_ROW.test(thread.meta.selector))
          .sort((a, b) => a.n - b.n)
      : []
  const lineOf = onRows.length ? await renderedLines(row.blobKey!, pull, event).catch(() => undefined) : undefined
  const matches = patchMatcher(files)
  return {
    files: files.map((file) => ({
      path: file.filename,
      patch: file.patch,
      status: file.status,
      previousPath: file.previous_filename,
    })),
    comments: onRows.flatMap((thread) => {
      const anchor = lineOf?.(thread.meta.selector)
      if (!anchor || !matches(anchor)) return []
      const side = anchor.side === "LEFT" ? "deletions" : "additions"
      return [{ n: thread.n, path: anchor.path, side, lineNumber: anchor.line }]
    }),
  }
}

const coverageMarker = /(?:^|\n)<!-- drop-review:v1:((?: [\w-]+)*) -->\s*$/

function reviewCoverage(reviews: GitHubReview[], githubId: number) {
  const sent = new Set<string>()
  const external = reviews.filter((review) => {
    if (review.user?.id !== githubId || !review.submitted_at) return false
    const marker = review.body?.match(coverageMarker)
    if (!marker) return true
    for (const id of marker[1]!.split(" ").filter(Boolean)) sent.add(id)
    return false
  })
  return { sent, since: lastReviewAt(external, githubId) }
}

type Coverage = ReturnType<typeof reviewCoverage>
type Threads = Awaited<ReturnType<typeof threadsFor>>["threads"]

const unsentIn = (threads: Threads, who: Identity, { sent, since }: Coverage, preview?: string) =>
  threads
    .filter((thread) => !preview || thread.meta.page?.startsWith(`${preview}/`))
    .sort((a, b) => a.n - b.n)
    .flatMap((thread) => {
      const messages = thread.messages.filter(
        (message) =>
          message.author.id === who.userId && !message.actor && message.createdAt > since && !sent.has(message.id),
      )
      return messages.length && !thread.meta.requestPending ? [{ thread, messages }] : []
    })

async function commentsSince(rows: DropRow[], who: Identity, coverage: Coverage, pull: Pull, event: H3Event) {
  const origin = event.url.origin
  const items = await Promise.all(
    rows.map(async (row) => {
      const { threads, attachments } = await threadsFor(row)
      const written = unsentIn(threads, who, coverage, pull.preview)
      const shotIds = new Set(written.map(({ thread }) => thread.meta.dropId))
      shotIds.delete(row.id)
      const captures = row.kind === "site" && shotIds.size ? await findDrops([...shotIds], event) : undefined
      const page = `${origin}${dropPath(toSummary(row))}`
      const lineOf =
        row.kind === "markdown" &&
        row.blobKey &&
        written.some(({ thread }) => thread.version === row.version && DIFF_ROW.test(thread.meta.selector))
          ? await renderedLines(row.blobKey, pull, event).catch(() => undefined)
          : undefined
      const imageUrl = async (id: string) => `${origin}/api/review-images/${await reviewImageTicket(event, id)}`
      const comments = await Promise.all(
        written.map(async ({ thread, messages }) => {
          const imageIds = messages.flatMap((message) =>
            message.attachments.filter((id) => {
              const type = attachments.get(id)?.contentType
              return COMMENT_IMAGE_TYPES.some((known) => known === type)
            }),
          )
          const capture = captures?.get(thread.meta.dropId)
          if (
            capture?.kind === "image" &&
            COMMENT_IMAGE_TYPES.some((type) => type === capture.contentType) &&
            capture.parentId === row.id &&
            capture.blobKey &&
            !capture.trashedAt &&
            !capture.expired &&
            permissions(capture, who).view
          )
            imageIds.unshift(capture.id)
          const url = new URL(page)
          url.searchParams.set("comment", String(thread.n))
          const line = thread.version === row.version ? lineOf?.(thread.meta.selector) : undefined
          return {
            n: thread.n,
            url: url.href,
            text: messages.map((message) => message.body),
            screenshots: await Promise.all(imageIds.map(imageUrl)),
            ...(line ? { line } : {}),
          }
        }),
      )
      return {
        title: row.title,
        url: page,
        public: isPublic(row.share),
        comments,
        messageIds: written.flatMap(({ messages }) => messages.map(({ id }) => id)),
      }
    }),
  )
  return items.filter((item) => item.comments.length)
}

async function renderedLines(blobKey: string, pull: Pull, event: H3Event) {
  const { renderMarkdownCached } = await import("./markdown-document")
  return diffLines((await renderMarkdownCached(blobKey, () => readText(blobKey), event)).html, pull)
}

const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n")

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

function withLink(comment: ReviewComment, text: string, quote: boolean) {
  if (comment.screenshots.length)
    return `${text}\n\n${comment.screenshots
      .map((src, index) => {
        const alt = `Screenshot${comment.screenshots.length > 1 ? ` ${index + 1}` : ""} for comment ${comment.n}`
        return `<a href="${escaped(comment.url)}"><img src="${escaped(src)}" width="560" alt="${alt}"></a>`
      })
      .join("\n\n")}`
  const arrow = `[↗](${comment.url} "Open in Drop")`
  return /(?:^|\n)(?:> )?\s*(?:```|~~~)[^\n]*$/.test(text)
    ? `${text}\n${quote ? "> " : ""}${arrow}`
    : `${text} ${arrow}`
}

export function reviewBody(message: string, items: ReviewItem[]) {
  const parts = message.trim() ? [message.trim()] : []
  for (const item of items) {
    const comments = item.comments.map((comment) => withLink(comment, comment.text.map(quoted).join("\n>\n"), true))
    parts.push(
      `${comments.join("\n\n")}\n\n<sub>From <a href="${escaped(item.url)}">${escaped(item.title)}</a> in Drop</sub>`,
    )
  }
  return parts.join("\n\n")
}

export async function pullDrops(event: H3Event, row: DropRow, who: Identity, preview?: string): Promise<PullDrop[]> {
  const pull = await pullRequestFor(row, who, event, preview)
  if (!pull) return []
  const folder = row.kind === "folder" ? row : row.parentId ? await findDrop(row.parentId, event) : null
  const inside =
    folder && permissions(folder, who).view ? await listFolder(folder, event, { who, appPaths: false }) : []
  const found = await findDrops(
    inside.filter((child) => child.kind !== "folder" && child.kind !== "link").map((child) => child.id),
    event,
  )
  const linked = folder && (await pullRequestFor(folder, who, event))
  const rows = [...found.values()].filter((child) => {
    if (child.id === row.id) return true
    if (child.expired || child.trashedAt || !permissions(child, who).view) return false
    const own = explicitPull(child)
    if (own) return samePull(own, pull)
    return !previewPullsOf(child) && !!linked && samePull(linked, pull)
  })
  if (row.kind !== "folder" && !found.has(row.id)) rows.unshift(row)
  const { github: provider, id } = await githubFor(event, who.userId)
  const github = pullRequests(provider)
  const [reviews, byDrop] = await Promise.all([github.reviews(pull.repo, pull.number), recentThreadsForDrops(rows)])
  const coverage = reviewCoverage(reviews, id)
  return rows.map((child, i) => {
    const threads = byDrop[i]!
    return {
      id: child.id,
      title: child.title,
      kind: child.kind,
      path: dropPath(toSummary(child)),
      pending: unsentIn(threads, who, coverage, child.id === row.id ? pull.preview : undefined).length,
      reviewed: threads.some((thread) => thread.messages.some((message) => coverage.sent.has(message.id))),
    }
  })
}

export async function sendReview(
  event: H3Event,
  row: DropRow,
  who: Identity,
  input: { target: Target; preview?: string; event: ReviewEvent; message: string },
) {
  const pull = await pullRequestFor(row, who, event, input.preview)
  if (!pull || !samePull(pull, input.target))
    throw new HTTPError({
      status: 409,
      statusText: "The linked pull request changed. Check the target before sending again.",
      data: { targetChanged: true },
    })
  const { github: provider, id } = await githubFor(event, who.userId)
  const github = pullRequests(provider)
  const reviews = await github.reviews(pull.repo, pull.number)
  const found = await commentsSince([row], who, reviewCoverage(reviews, id), pull, event)
  let pulled: ReturnType<typeof github.pull> | undefined
  const pullOf = () => (pulled ??= github.pull(pull.repo, pull.number))
  const hidesScreenshots = found.some(
    (item) => !item.public && item.comments.some((comment) => comment.screenshots.length),
  )
  const repoPrivate = hidesScreenshots
    ? await pullOf().then(
        (details) => details.private,
        () => false,
      )
    : true
  const items = repoPrivate
    ? found
    : found.map((item) =>
        item.public ? item : { ...item, comments: item.comments.map((comment) => ({ ...comment, screenshots: [] })) },
      )
  const body = reviewBody(input.message, items)
  if (!body && input.event !== "APPROVE")
    throw new HTTPError({ status: 400, statusText: "Write a message: you have no new comments in Drop to send." })
  const ids = [...new Set(items.flatMap((item) => item.messageIds))]
  const marker = `<!-- drop-review:v1:${ids.length ? ` ${ids.join(" ")}` : ""} -->`
  const marked = (text: string) => (text ? `${text}\n\n${marker}` : marker)
  const comparison = items.some((item) => item.comments.some((comment) => comment.line))
    ? await pullOf()
        .then((details) => github.comparison(pull.repo, details))
        .catch(() => undefined)
    : undefined
  let inline: string | undefined
  if (comparison) {
    const matches = patchMatcher(comparison.files)
    const comments: LineComment[] = []
    const unpinned = items
      .map((item) => ({
        ...item,
        comments: item.comments.filter((comment) => {
          if (!comment.line || !matches(comment.line)) return true
          const { path, side, line } = comment.line
          comments.push({ path, side, line, body: withLink(comment, comment.text.join("\n\n"), false) })
          return false
        }),
      }))
      .filter((item) => item.comments.length)
    if (comments.length)
      inline = await github.review(pull.repo, pull.number, {
        event: input.event,
        body: marked(reviewBody(input.message, unpinned)),
        commit_id: comparison.head,
        comments,
      })
  }
  const url = inline ?? (await github.review(pull.repo, pull.number, { event: input.event, body: marked(body) }))
  return { url, comments: items.reduce((sum, item) => sum + item.comments.length, 0) }
}
