import { defineCachedFunction } from "nitro/cache"
import { githubTickets } from "@vite-hub/forge/tickets"
import { type GitHubProvider, repoRef } from "vite-hub/forge"
import type { H3Event } from "vite-hub/server"
import type { GitHubPull, PullTicket } from "#shared/types"
import { githubFor } from "./github-review"

export async function ticketFor(github: GitHubProvider, pull: GitHubPull): Promise<PullTicket | null> {
  const tickets = githubTickets(github)
  const signal = AbortSignal.timeout(10_000)
  const [ref] = await tickets.forPullRequest(
    {
      forge: "github",
      instance: "github.com",
      repo: repoRef({ forge: "github", instance: "github.com" }, pull.repo),
      kind: "pull_request",
      number: String(pull.number),
    },
    { signal },
  )
  const ticket = ref && (await tickets.get(ref, { signal }))
  if (!ticket) return null
  const { createdAt: _created, updatedAt: _updated, ...shown } = ticket
  return shown
}

export const readTicket = defineCachedFunction(
  async (event: H3Event, userId: string, pull: GitHubPull) => ticketFor((await githubFor(event, userId)).github, pull),
  {
    name: "github-ticket",
    maxAge: 30,
    getKey: (_event, userId, pull) => `${userId}:${pull.repo.toLowerCase()}#${pull.number}`,
  },
)
