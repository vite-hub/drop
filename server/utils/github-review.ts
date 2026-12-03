import { and, eq, inArray, isNull } from "drizzle-orm"
import { type H3Event, HTTPError } from "h3"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { useServerEnv } from "vite-hub/env"
import { dropPath } from "#shared/links"
import { pullRequestOf } from "#shared/resources"
import type { GitHubReviewLink } from "#shared/types"
import { account, drops } from "../databases/default/index"
import { threadsFor } from "./comments"
import { type DropRow, findDrop, findDrops, listFolder, permissions, toSummary } from "./drops"
import type { Identity } from "./identity"
import { resourcesOf } from "./resources"
import { seal, unseal } from "./review"

export const PROVIDER = "github-app"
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
})
export type GitHubReview = v.InferOutput<typeof Review>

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
    async review(repo: string, number: number, input: { event: ReviewEvent; body: string }) {
      const response = await call(`/repos/${repo}/pulls/${number}/reviews`, {
        method: "POST",
        body: JSON.stringify(input),
      })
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

export const githubReviewEnabled = (event?: H3Event) => githubUser(event) !== undefined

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

type Pull = { repo: string; number: number; url: string; folderId?: string }

const firstPull = (urls: (string | null | undefined)[]) => {
  for (const url of urls) {
    const pull = url ? pullRequestOf(url) : null
    if (pull && url) return { ...pull, url }
  }
  return null
}

export async function pullRequestFor(row: DropRow): Promise<Pull | null> {
  const own = firstPull(resourcesOf(row).map((resource) => resource.url))
  if (own) return own
  const folders = [...(row.kind === "folder" ? [row] : []), ...(row.ancestors ?? [])].filter(
    (node) => node.kind === "folder",
  )
  if (!folders.length) return null
  const links = await db
    .select({ parentId: drops.parentId, siteUrl: drops.siteUrl, createdAt: drops.createdAt })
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
  for (const folder of folders) {
    const pull = firstPull(
      links
        .filter((link) => link.parentId === folder.id)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((link) => link.siteUrl),
    )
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
  const pull = await pullRequestFor(row)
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

export interface ReviewItem {
  title: string
  url: string
  comments: { n: number; url: string; text: string[]; screenshots: string[] }[]
}

export async function commentsSince(
  rows: DropRow[],
  userId: string,
  since: number,
  origin: string,
): Promise<ReviewItem[]> {
  const items = await Promise.all(
    rows.map(async (row): Promise<ReviewItem> => {
      const { threads, attachments } = await threadsFor(row)
      const page = `${origin}${dropPath(toSummary(row))}`
      const comments = threads
        .sort((a, b) => a.n - b.n)
        .flatMap((thread) => {
          const written = thread.messages.filter(
            (message) => message.author.id === userId && !message.actor && message.createdAt > since,
          )
          if (!written.length) return []
          const shots = written.flatMap((message) =>
            message.attachments.flatMap((id) => {
              const file = attachments.get(id)
              return file ? [new URL(file.url, origin).href] : []
            }),
          )
          const url = new URL(page)
          url.searchParams.set("comment", String(thread.n))
          return [{ n: thread.n, url: url.href, text: written.map((message) => message.body), screenshots: shots }]
        })
      return { title: row.title, url: page, comments }
    }),
  )
  return items.filter((item) => item.comments.length)
}

const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n")

export function reviewBody(message: string, items: ReviewItem[]) {
  const parts = message.trim() ? [message.trim()] : []
  if (items.length) {
    const groups = items.map((item) => {
      const comments = item.comments.map((comment) => {
        const links = [
          `[comment ${comment.n}](${comment.url})`,
          ...comment.screenshots.map((url, index) =>
            comment.screenshots.length > 1
              ? `[screenshot ${index + 1} in Drop](${url})`
              : `[screenshot in Drop](${url})`,
          ),
        ].join(" · ")
        return `${comment.text.map(quoted).join("\n>\n")}\n\n${links}`
      })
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
  const rows = [...found.values()].filter((child) => !child.expired && !child.trashedAt && permissions(child, who).view)
  return rows.some((child) => child.id === row.id) || row.kind === "folder" ? rows : [row, ...rows]
}

export async function sendReview(
  event: H3Event,
  row: DropRow,
  who: Identity,
  input: { event: ReviewEvent; message: string },
) {
  const pull = await pullRequestFor(row)
  if (!pull) throw new HTTPError({ status: 404, statusText: "This drop links no pull request." })
  const { token, id } = await tokenFor(event, who.userId)
  const github = requireGitHubReview(event).provider({ token })
  const [reviews, rows] = await Promise.all([
    github.reviews(pull.repo, pull.number),
    reviewedDrops(event, row, pull, who),
  ])
  const items = await commentsSince(rows, who.userId, lastReviewAt(reviews, id), event.url.origin)
  const body = reviewBody(input.message, items)
  if (!body && input.event !== "APPROVE")
    throw new HTTPError({ status: 400, statusText: "Write a message: you have no new comments in Drop to send." })
  const url = await github.review(pull.repo, pull.number, { event: input.event, body })
  return { url, comments: items.reduce((sum, item) => sum + item.comments.length, 0) }
}
