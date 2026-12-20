import { defineCachedFunction } from "nitro/cache"
import * as v from "valibot"
import { type Check, ForgeApiError, type GitHubProvider, RateLimitedError, repoRef, type Thread } from "vite-hub/forge"
import { type H3Event, HTTPError } from "vite-hub/server"
import type {
  GitHubActor,
  GitHubChecks,
  GitHubComment,
  GitHubPull,
  GitHubPullDetails,
  GitHubPullEvent,
  GitHubPullRead,
  GitHubReviewer,
  GitHubSectionError,
  GitHubTruncated,
} from "#shared/types"
import { findDrop, permissions } from "./drops"
import { githubFor, pullRequestFor, requireReviewer, reviewFailure } from "./github-review"
import { routeId } from "./params"

type Listed<K extends "reviewThreads" | "comments" | "events"> = Awaited<
  ReturnType<ReturnType<GitHubProvider["threads"][K]>["page"]>
>["items"][number]
type Actor = NonNullable<Thread["author"]>

const GITHUB = { forge: "github", instance: "github.com" } as const
const PAGE = 100
const LIMIT = 500

const defined = <T extends object>(value: T) =>
  // SAFETY: only keys whose value is undefined are dropped, which an optional key of T allows.
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T
const iso = (date: Date | undefined) => date?.toISOString()

const toActor = ({ login, id, name, avatarUrl, url, isBotHint }: Actor): GitHubActor =>
  defined({ login, id, name, avatarUrl, url, isBotHint })

const PullRaw = v.object({ mergeable_state: v.optional(v.nullable(v.string())) })
const Linked = v.object({ html_url: v.optional(v.string()) })

function toDetails(thread: Thread): GitHubPullDetails {
  const raw = v.safeParse(PullRaw, thread.raw)
  const { branches, stats } = thread
  return defined({
    number: Number(thread.ref.number),
    title: thread.title,
    body: thread.body,
    state: thread.state,
    isDraft: thread.isDraft,
    author: thread.author && toActor(thread.author),
    branches: branches && {
      head: defined({ ref: branches.head.ref, sha: branches.head.sha }),
      base: defined({ ref: branches.base.ref, sha: branches.base.sha }),
    },
    labels: thread.labels.map(({ name, colour, description }) => defined({ name, colour, description })),
    stats:
      stats &&
      defined({
        additions: stats.additions,
        deletions: stats.deletions,
        changedFileCount: stats.changedFileCount,
        commitCount: stats.commitCount,
      }),
    url: thread.url,
    createdAt: iso(thread.createdAt),
    updatedAt: iso(thread.updatedAt),
    closedAt: iso(thread.closedAt),
    mergedAt: iso(thread.mergedAt),
    mergedBy: thread.mergedBy && toActor(thread.mergedBy),
    mergeState: (raw.success && raw.output.mergeable_state) || undefined,
  })
}

function toReviewers(requested: Thread["reviewers"], events: Listed<"events">[]): GitHubReviewer[] {
  const reviewed = new Map<string, GitHubReviewer>()
  for (const { actor, detail } of events) {
    if (detail?.type !== "review" || detail.state === "pending" || !actor) continue
    const before = reviewed.get(actor.login)?.state
    if (detail.state === "commented" && before && before !== "commented") continue
    reviewed.set(actor.login, { actor: toActor(actor), state: detail.state })
  }
  for (const { actor } of requested) reviewed.delete(actor.login)
  return [
    ...requested.map(({ actor, state, isTeam }) => defined({ actor: toActor(actor), state, isTeam })),
    ...reviewed.values(),
  ]
}

const toChecks = (summary: NonNullable<Thread["checks"]>, checks: Check[]): GitHubChecks => ({
  summary: defined({ state: summary.state, total: summary.total, failed: summary.failed, url: summary.url }),
  items: checks.map(({ ref, name, state, url, startedAt, completedAt }) =>
    defined({ id: ref.id, name, state, url, startedAt: iso(startedAt), completedAt: iso(completedAt) }),
  ),
})

const toMessage = (id: string, comment: { body: string; author?: Actor; createdAt?: Date; url?: string }) =>
  defined({
    id: `github:${id}`,
    body: comment.body,
    authorId: `github:${comment.author?.id ?? "ghost"}`,
    authorName: comment.author?.name ?? comment.author?.login ?? "ghost",
    authorImage: comment.author?.avatarUrl ?? null,
    createdAt: comment.createdAt?.getTime() ?? 0,
    url: comment.url,
  })

function toComments(threads: Listed<"reviewThreads">[], comments: Listed<"comments">[]): GitHubComment[] {
  const onLines = threads.flatMap((thread): GitHubComment[] => {
    const [first, ...replies] = thread.comments
    if (!first) return []
    return [
      defined({
        ...toMessage(thread.id, first),
        source: "github" as const,
        kind: "text" as const,
        resolved: thread.resolved,
        path: thread.path,
        line: thread.line,
        startLine: thread.startLine,
        side: thread.side,
        outdated: thread.outdated,
        replies: replies.map((reply, index) => toMessage(reply.ref?.id ?? `${thread.id}:${index + 1}`, reply)),
      }),
    ]
  })
  const onPull = comments.map((comment): GitHubComment => ({
    ...toMessage(comment.ref.id, comment),
    source: "github",
    kind: "page",
    resolved: false,
    replies: [],
  }))
  return [...onLines, ...onPull].sort((a, b) => a.createdAt - b.createdAt)
}

function toDetail(detail: Listed<"events">["detail"]): GitHubPullEvent["detail"] {
  if (detail?.type === "review")
    return defined({ type: detail.type, state: detail.state, stateRaw: detail.stateRaw, body: detail.body })
  if (detail?.type === "state_change")
    return defined({ type: detail.type, state: detail.state, draft: detail.draft, reason: detail.reason })
}

function toEvents(timeline: Listed<"events">[], thread?: Thread, checks: Check[] = []): GitHubPullEvent[] {
  const events = timeline.flatMap((event): GitHubPullEvent[] => {
    const { kind } = event
    if (kind !== "commit" && kind !== "review" && kind !== "state_change") return []
    if (event.detail?.type === "review" && event.detail.state === "pending") return []
    const linked = v.safeParse(Linked, event.payload)
    return [
      defined({
        id: event.id,
        kind,
        kindRaw: event.kindRaw ?? kind,
        summary: event.summary,
        occurredAt: event.occurredAt.toISOString(),
        actor: event.actor && toActor(event.actor),
        detail: toDetail(event.detail),
        url: linked.success ? linked.output.html_url : undefined,
      }),
    ]
  })
  if (thread?.createdAt)
    events.push(
      defined({
        id: "opened",
        kind: "state_change" as const,
        kindRaw: "opened",
        summary: `${thread.author?.login ?? "someone"} opened`,
        occurredAt: thread.createdAt.toISOString(),
        actor: thread.author && toActor(thread.author),
        detail: { type: "state_change" as const, state: "open" as const },
      }),
    )
  for (const check of checks)
    if (check.completedAt)
      events.push(
        defined({
          id: `check:${check.ref.id}`,
          kind: "other" as const,
          kindRaw: "check",
          summary: `${check.name} finished (${check.state})`,
          occurredAt: check.completedAt.toISOString(),
          url: check.url,
        }),
      )
  return events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
}

export async function collect<T>(listing: AsyncIterable<T>) {
  const items: T[] = []
  for await (const item of listing) {
    if (items.length === LIMIT) return { items, truncated: true }
    items.push(item)
  }
  return { items, truncated: false }
}

const rejection = (...parts: PromiseSettledResult<unknown>[]) =>
  parts.find((part): part is PromiseRejectedResult => part.status === "rejected")?.reason

const forbidden = (): GitHubSectionError => ({
  code: "forbidden",
  message: "GitHub didn't let you read this pull request. The Drop GitHub App may not be installed on it.",
})

const unreachable = (): GitHubSectionError => ({ code: "unreachable", message: "GitHub didn't answer. Try again." })

function sectionError(error: unknown): GitHubSectionError {
  if (error instanceof RateLimitedError)
    return defined({
      code: "rate_limited" as const,
      message: "GitHub's rate limit is used up. Try again later.",
      retryAt: iso(error.resetAt),
    })
  if (error instanceof ForgeApiError && (error.status === 403 || error.status === 404)) return forbidden()
  return unreachable()
}

export const pullRef = (pull: Pick<GitHubPull, "repo" | "number">) => ({
  ...GITHUB,
  repo: repoRef(GITHUB, pull.repo),
  kind: "pull_request" as const,
  number: String(pull.number),
})

export const readPull = defineCachedFunction(
  async (event: H3Event, userId: string, pull: GitHubPull): Promise<GitHubPullRead> => {
    const { github } = await githubFor(event, userId)
    const signal = AbortSignal.timeout(10_000)
    const ref = pullRef(pull)
    const listing = { perPage: PAGE, signal }
    const reading = github.threads.get(ref, { signal })
    const [thread, checks, threads, comments, timeline] = await Promise.allSettled([
      reading,
      reading.then(({ branches }) => github.checks.list(ref.repo, branches?.head.sha ?? "", { signal })),
      collect(github.threads.reviewThreads(ref, listing)),
      collect(github.threads.comments(ref, listing)),
      collect(github.threads.events(ref, listing)),
    ])
    for (const part of [thread, checks, threads, comments, timeline]) {
      const error = rejection(part)
      if (error instanceof ForgeApiError && error.status === 401) throw reviewFailure(401, "")
    }

    const read: GitHubPullRead = { pull, errors: {} }
    const truncated = new Set<GitHubTruncated>()
    const details = thread.status === "fulfilled" ? thread.value : undefined
    const history = timeline.status === "fulfilled" ? timeline.value.items : undefined
    if (timeline.status === "fulfilled" && timeline.value.truncated) truncated.add("events").add("reviewers")
    const headChecks = checks.status === "fulfilled" ? checks.value.items : undefined

    if (details) {
      read.details = toDetails(details)
      read.reviewers = toReviewers(details.reviewers, history ?? [])
      if (!history) read.errors.reviewers = sectionError(rejection(timeline))
    } else read.errors.details = read.errors.reviewers = sectionError(rejection(thread))

    if (headChecks && details?.checks) {
      read.checks = toChecks(details.checks, headChecks)
      const warning = checks.status === "fulfilled" ? checks.value.warnings?.[0] : undefined
      if (warning) read.errors.checks = [403, 404].includes(warning.cause?.status ?? 0) ? forbidden() : unreachable()
    } else read.errors.checks = sectionError(rejection(checks))

    if (threads.status === "fulfilled" && comments.status === "fulfilled") {
      read.comments = toComments(threads.value.items, comments.value.items)
      if (threads.value.truncated || comments.value.truncated) truncated.add("comments")
    } else read.errors.comments = sectionError(rejection(threads, comments))

    if (history) read.events = toEvents(history, details, headChecks)
    else read.errors.events = sectionError(rejection(timeline))
    if (truncated.size) read.truncated = [...truncated]
    return read
  },
  {
    name: "github-pull",
    maxAge: 30,
    getKey: (_event, userId, pull) => `${userId}:${pull.repo.toLowerCase()}#${pull.number}`,
    validate: (entry) => !!entry.value && !Object.keys(entry.value.errors).length,
  },
)

export async function linkedPull(event: H3Event) {
  const { who } = await requireReviewer(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 404, statusText: "Not found" })
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).comment)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const pull = await pullRequestFor(drop, who, event, event.url.searchParams.get("preview") ?? undefined)
  if (!pull) throw new HTTPError({ status: 404, statusText: "This drop links no pull request." })
  return { userId: who.userId, pull: { url: pull.url, repo: pull.repo, number: pull.number } }
}
