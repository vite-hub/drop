import { ForgeApiError } from "vite-hub/forge"
import type { H3Event } from "vite-hub/server"
import { HTTPError } from "vite-hub/server"
import type { GitHubPull } from "#shared/types"
import { githubFor, reviewFailure } from "./github-review"
import { collect, pullRef } from "./github-pull"

export type ThreadChange =
  | { action: "reply"; body: string; thread?: string }
  | { action: "resolve" | "reopen"; thread: string }

export async function changeThread(event: H3Event, userId: string, pull: GitHubPull, change: ThreadChange) {
  const { github } = await githubFor(event, userId)
  const ref = pullRef(pull)
  const signal = AbortSignal.timeout(10_000)
  try {
    if (change.action === "reply" && !change.thread) {
      const { ref: posted } = await github.threads.createComment(ref, change.body, { signal })
      return { id: `github:${posted.id}` }
    }
    const { items } = await collect(github.threads.reviewThreads(ref, { perPage: 100, signal }))
    const found = items.find(({ id }) => id === change.thread)
    const first = found?.comments[0]
    if (!found || !first)
      throw new HTTPError({ status: 404, statusText: "This conversation is not on the pull request." })
    if (change.action === "reply") {
      const { ref: posted } = await github.threads.replyToReviewComment(ref, first, change.body, { signal })
      return { id: `github:${posted?.id ?? found.id}` }
    }
    if (change.action === "resolve") await github.threads.resolveReviewThread(ref, found.id, { signal })
    else await github.threads.unresolveReviewThread(ref, found.id, { signal })
    return { id: `github:${found.id}` }
  } catch (error) {
    if (error instanceof ForgeApiError) throw reviewFailure(error.status, "")
    throw error
  }
}
