import { and, eq, inArray, isNull } from "drizzle-orm"
import { type DefaultTreeAdapterTypes, parseFragment } from "parse5"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { useServerEnv } from "vite-hub/env"
import { dropPath } from "#shared/links"
import { pullRequestOf } from "#shared/resources"
import type { GitHubReviewLink } from "#shared/types"
import { account, drops } from "../databases/default/index"
import { threadsFor } from "./comments"
import { type DropRow, findDrop, findDrops, listFolder, permissions, readText, toSummary } from "./drops"
import type { Identity } from "./identity"
import { resourcesOf } from "./resources"
import { seal, unseal } from "./review"

const PROVIDER = "github-app"
export const CALLBACK_PATH = "/api/github-review/callback"
export const REVIEW_EVENTS = ["APPROVE", "REQUEST_CHANGES", "COMMENT"] as const
export type ReviewEvent = (typeof REVIEW_EVENTS)[number]

// Workaround: vite-hub/vitehub#6139

export interface ForgeUserGrant {
  token: string
  expiresAt: Date | undefined
  refreshToken: string | undefined
  refreshTokenExpiresAt: Date | undefined
  login: string
  id: number
}
type ForgeUserErrorCode = "FORGE_USER_AUTH_FAILED" | "FORGE_REQUEST_FAILED"
type Result<T> =
  | [error: { code: ForgeUserErrorCode; status?: number; message: string }, value: undefined]
  | [undefined, T]

const API = "https://api.github.com"
const HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "vitehub-drop",
  "X-GitHub-Api-Version": "2022-11-28",
}

const TokenResponse = v.object({
  access_token: v.string(),
  expires_in: v.optional(v.number()),
  refresh_token: v.optional(v.string()),
  refresh_token_expires_in: v.optional(v.number()),
})
const GitHubUser = v.object({ login: v.string(), id: v.number() })
const Review = v.object({
  user: v.nullable(v.object({ id: v.number() })),
  submitted_at: v.optional(v.nullable(v.string())),
  body: v.optional(v.nullable(v.string())),
})
export type GitHubReview = v.InferOutput<typeof Review>
const Commit = v.object({ sha: v.pipe(v.string(), v.regex(/^[\da-f]{40}$/i)) })
const PullRevision = v.object({ base: Commit, head: Commit })
const Comparison = v.object({
  files: v.array(v.object({ filename: v.string(), patch: v.optional(v.string()) })),
})

const inSeconds = (seconds: number | undefined, now: number) => (seconds ? new Date(now + seconds * 1000) : undefined)

async function grantOf(response: Response, signal?: AbortSignal): Promise<Result<ForgeUserGrant>> {
  const parsed = response.ok ? v.safeParse(TokenResponse, await response.json()) : null
  if (!parsed?.success)
    return [
      { code: "FORGE_USER_AUTH_FAILED", status: response.status, message: "GitHub didn't grant a token." },
      undefined,
    ]
  const now = Date.now()
  const { access_token: token } = parsed.output
  const me = await fetch(`${API}/user`, { headers: { ...HEADERS, Authorization: `Bearer ${token}` }, signal })
  const user = me.ok ? v.safeParse(GitHubUser, await me.json()) : null
  if (!user?.success)
    return [{ code: "FORGE_REQUEST_FAILED", status: me.status, message: "GitHub didn't say who signed in." }, undefined]
  return [
    undefined,
    {
      token,
      expiresAt: inSeconds(parsed.output.expires_in, now),
      refreshToken: parsed.output.refresh_token,
      refreshTokenExpiresAt: inSeconds(parsed.output.refresh_token_expires_in, now),
      login: user.output.login,
      id: user.output.id,
    },
  ]
}

function githubUser(event?: H3Event) {
  const env = useServerEnv(event).drop.githubReview
  const clientId = env?.clientId?.unseal()
  const clientSecret = env?.clientSecret?.unseal()
  if (!clientId || !clientSecret) return undefined
  const grant = (body: Record<string, string>, signal?: AbortSignal) =>
    fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { ...HEADERS, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...body }),
      signal,
    }).then((response) => grantOf(response, signal))
  return {
    authorizeUrl({ redirectUri, state }: { redirectUri: string; state: string }) {
      const url = new URL("https://github.com/login/oauth/authorize")
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString()
      return url.href
    },
    exchange: ({ code, redirectUri, signal }: { code: string; redirectUri: string; signal?: AbortSignal }) =>
      grant({ code, redirect_uri: redirectUri }, signal),
    refresh: ({ refreshToken, signal }: { refreshToken: string; signal?: AbortSignal }) =>
      grant({ grant_type: "refresh_token", refresh_token: refreshToken }, signal),
    provider: ({ token }: { token: string }) => pullRequests(token),
  }
}

function pullRequests(token: string) {
  const call = (path: string, init?: RequestInit) =>
    fetch(`${API}${path}`, {
      ...init,
      headers: {
        ...HEADERS,
        Authorization: `Bearer ${token}`,
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(10_000),
    })
  return {
    async reviews(repo: string, number: number): Promise<GitHubReview[]> {
      const all: GitHubReview[] = []
      for (let page = 1; page <= 10; page++) {
        const response = await call(`/repos/${repo}/pulls/${number}/reviews?per_page=100&page=${page}`)
        if (!response.ok) throw await githubFailure(response)
        const parsed = v.parse(v.array(Review), await response.json())
        all.push(...parsed)
        if (parsed.length < 100) break
      }
      return all
    },
    async comparison(repo: string, number: number) {
      const pull = await call(`/repos/${repo}/pulls/${number}`)
      if (!pull.ok) return
      const { base, head } = v.parse(PullRevision, await pull.json())
      const comparison = await call(`/repos/${repo}/compare/${base.sha}...${head.sha}?per_page=1`)
      if (!comparison.ok) return
      const { files } = v.parse(Comparison, await comparison.json())
      return { head: head.sha, files }
    },
    async review(
      repo: string,
      number: number,
      input: { event: ReviewEvent; body: string } & (
        | { commit_id: string; comments: LineComment[] }
        | { comments?: never }
      ),
    ) {
      const response = await call(`/repos/${repo}/pulls/${number}/reviews`, {
        method: "POST",
        body: JSON.stringify(input),
      })
      if (response.status === 422 && input.comments?.length) return undefined
      if (!response.ok) throw await githubFailure(response)
      return v.parse(v.object({ html_url: v.string() }), await response.json()).html_url
    },
  }
}

const GitHubError = v.object({
  message: v.optional(v.string()),
  errors: v.optional(v.array(v.union([v.string(), v.object({ message: v.optional(v.string()) })]))),
})

async function githubFailure(response: Response) {
  const parsed = v.safeParse(GitHubError, await response.json().catch(() => null))
  const details = parsed.success
    ? [
        parsed.output.message,
        ...(parsed.output.errors ?? []).map((item) => (typeof item === "string" ? item : item.message)),
      ]
    : []
  return reviewFailure(response.status, details.filter(Boolean).join(": "))
}

const githubReviewEnabled = (event?: H3Event) => githubUser(event) !== undefined

export function requireGitHubReview(event: H3Event) {
  const user = githubUser(event)
  if (!user) throw new HTTPError({ status: 404, statusText: "Not found" })
  return user
}

export function reviewFailure(status: number, message: string) {
  if (/own pull request/i.test(message))
    return new HTTPError({
      status: 422,
      statusText: "You opened this pull request, so GitHub only lets you comment on it. Pick Comment and send again.",
    })
  if (status === 401)
    return new HTTPError({ status: 409, statusText: "Connect GitHub again.", data: { connect: true } })
  if (status === 403 || status === 404)
    return new HTTPError({
      status: 403,
      statusText: "GitHub didn't let you review this pull request. The Drop GitHub App may not be installed on it.",
    })
  return new HTTPError({ status: 502, statusText: `GitHub refused the review${message ? `: ${message}` : "."}` })
}

type Target = Pick<GitHubReviewLink, "repo" | "number">
type Pull = Target & { url: string; folderId?: string }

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

export async function pullRequestFor(row: DropRow, who: Identity, event?: H3Event): Promise<Pull | null> {
  const own = explicitPull(row)
  if (own) return own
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
    if (pull) return { ...pull, folderId: folder.id }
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
  if (!who || who.actorKind !== "browser" || !githubReviewEnabled(event) || !permissions(row, who).comment) return
  const pull = await pullRequestFor(row, who, event)
  if (!pull) return
  const link: GitHubReviewLink = { url: pull.url, repo: pull.repo, number: pull.number, connected: false }
  link.connected = Boolean(await accountOf(who.userId))
  return link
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

export async function saveGrant(event: H3Event, userId: string, grant: ForgeUserGrant) {
  const values = {
    accountId: String(grant.id),
    accessToken: await sealToken(event, grant.token),
    refreshToken: grant.refreshToken ? await sealToken(event, grant.refreshToken) : null,
    accessTokenExpiresAt: grant.expiresAt ?? null,
    refreshTokenExpiresAt: grant.refreshTokenExpiresAt ?? null,
    updatedAt: new Date(),
  }
  const existing = await accountOf(userId)
  if (existing) await db.update(account).set(values).where(eq(account.id, existing.id))
  else await db.insert(account).values({ id: crypto.randomUUID(), providerId: PROVIDER, userId, ...values })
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
  await saveGrant(event, userId, grant)
  return { token: grant.token, id: grant.id }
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

export interface ReviewItem {
  title: string
  url: string
  comments: { n: number; url: string; text: string[]; screenshots: string[]; line?: DiffAnchor }[]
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

async function commentsSince(
  rows: DropRow[],
  who: Identity,
  { sent, since }: ReturnType<typeof reviewCoverage>,
  pull: Pull,
  event: H3Event,
) {
  const origin = event.url.origin
  const items = await Promise.all(
    rows.map(async (row) => {
      const { threads, attachments } = await threadsFor(row)
      const written = threads
        .sort((a, b) => a.n - b.n)
        .flatMap((thread) => {
          const messages = thread.messages.filter(
            (message) =>
              message.author.id === who.userId && !message.actor && message.createdAt > since && !sent.has(message.id),
          )
          return messages.length && !thread.meta.requestPending ? [{ thread, messages }] : []
        })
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
      const comments = written.map(({ thread, messages }) => {
        const shots = messages.flatMap((message) =>
          message.attachments.flatMap((id) => {
            const file = attachments.get(id)
            return file ? [new URL(file.url, origin).href] : []
          }),
        )
        const capture = captures?.get(thread.meta.dropId)
        if (
          capture?.kind === "image" &&
          capture.parentId === row.id &&
          capture.blobKey &&
          !capture.trashedAt &&
          !capture.expired &&
          permissions(capture, who).view
        )
          shots.unshift(`${origin}${dropPath(toSummary(capture))}`)
        const url = new URL(page)
        url.searchParams.set("comment", String(thread.n))
        const line = thread.version === row.version ? lineOf?.(thread.meta.selector) : undefined
        return {
          n: thread.n,
          url: url.href,
          text: messages.map((message) => message.body),
          screenshots: shots,
          ...(line ? { line } : {}),
        }
      })
      return {
        title: row.title,
        url: page,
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

const linksOf = (comment: ReviewItem["comments"][number]) =>
  [
    `[comment ${comment.n}](${comment.url})`,
    ...comment.screenshots.map((url, index) =>
      comment.screenshots.length > 1 ? `[screenshot ${index + 1} in Drop](${url})` : `[screenshot in Drop](${url})`,
    ),
  ].join(" · ")

export function reviewBody(message: string, items: ReviewItem[]) {
  const parts = message.trim() ? [message.trim()] : []
  if (items.length) {
    const groups = items.map((item) => {
      const comments = item.comments.map(
        (comment) => `${comment.text.map(quoted).join("\n>\n")}\n\n${linksOf(comment)}`,
      )
      return `#### [${item.title.replaceAll(/[[\]]/g, "")}](${item.url})\n\n${comments.join("\n\n")}`
    })
    parts.push(`### Comments in Drop\n\n${groups.join("\n\n")}`)
  }
  return parts.join("\n\n")
}

async function reviewedDrops(event: H3Event, row: DropRow, pull: Pull, who: Identity) {
  const folder = pull.folderId ? await findDrop(pull.folderId, event) : null
  if (!folder || !permissions(folder, who).view) return [row]
  const children = await listFolder(folder, event, { who })
  const ids = children.filter((child) => child.kind !== "folder" && child.kind !== "link").map((child) => child.id)
  const found = await findDrops(ids, event)
  found.delete(row.id)
  const rows = [...found.values()].filter((child) => {
    if (child.expired || child.trashedAt || !permissions(child, who).view) return false
    const own = explicitPull(child)
    return !own || samePull(own, pull)
  })
  return row.kind === "folder" ? rows : [row, ...rows]
}

export async function sendReview(
  event: H3Event,
  row: DropRow,
  who: Identity,
  input: { target: Target; event: ReviewEvent; message: string },
) {
  const pull = await pullRequestFor(row, who, event)
  if (!pull || !samePull(pull, input.target))
    throw new HTTPError({
      status: 409,
      statusText: "The linked pull request changed. Check the target before sending again.",
      data: { targetChanged: true },
    })
  const { token, id } = await tokenFor(event, who.userId)
  const github = requireGitHubReview(event).provider({ token })
  const [reviews, rows] = await Promise.all([
    github.reviews(pull.repo, pull.number),
    reviewedDrops(event, row, pull, who),
  ])
  const items = await commentsSince(rows, who, reviewCoverage(reviews, id), pull, event)
  const body = reviewBody(input.message, items)
  if (!body && input.event !== "APPROVE")
    throw new HTTPError({ status: 400, statusText: "Write a message: you have no new comments in Drop to send." })
  const ids = [...new Set(items.flatMap((item) => item.messageIds))]
  const marker = `<!-- drop-review:v1:${ids.length ? ` ${ids.join(" ")}` : ""} -->`
  const marked = (text: string) => (text ? `${text}\n\n${marker}` : marker)
  const comparison = items.some((item) => item.comments.some((comment) => comment.line))
    ? await github.comparison(pull.repo, pull.number).catch(() => undefined)
    : undefined
  let inline: string | undefined
  if (comparison) {
    const patches = new Map(
      comparison.files.flatMap(({ filename, patch }) => (patch ? [[filename, patchLines(patch)]] : [])),
    )
    const comments: LineComment[] = []
    const unpinned = items
      .map((item) => ({
        ...item,
        comments: item.comments.filter((comment) => {
          if (!comment.line) return true
          const { path, side, line, change, text } = comment.line
          if (patches.get(path)?.get(`${change}${line}`) !== text) return true
          comments.push({ path, side, line, body: `${comment.text.join("\n\n")}\n\n${linksOf(comment)}` })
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
