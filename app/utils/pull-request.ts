import { mergeActivity, type ActivityTimelineEvent } from "vite-hub/ui"
import { writtenBy } from "#shared/agents"
import type { DropComment, GitHubPullRead } from "#shared/types"

const MERGE_STATES: Record<string, "clean" | "conflicts" | "blocked" | "behind"> = {
  clean: "clean",
  dirty: "conflicts",
  blocked: "blocked",
  behind: "behind",
}

export function pullRequestProps({ pull, details, reviewers, checks }: GitHubPullRead) {
  if (!details) return {}
  const [owner = "", name = ""] = pull.repo.split("/")
  return {
    pull: {
      ref: { number: String(details.number), repo: { owner, name } },
      title: details.title,
      state: details.state,
      isDraft: details.isDraft,
      author: details.author,
      reviewers,
      labels: details.labels,
      url: details.url ?? pull.url,
      updatedAt: details.updatedAt,
      branches: details.branches,
      checks: checks?.summary,
      stats: details.stats,
    },
    checks: checks?.items,
    mergeState: details.mergeState ? MERGE_STATES[details.mergeState] : undefined,
  }
}

export function pullTimeline(events: GitHubPullRead["events"] = [], comments: DropComment[] = []) {
  const github = events.map((event): ActivityTimelineEvent => ({
    id: `github:${event.id}`,
    source: event.kindRaw === "check" ? "check" : "pull_request",
    kind: event.kindRaw,
    at: event.occurredAt,
    actor: event.actor,
    summary: event.summary,
    url: event.url,
  }))
  const drop = comments.map((comment): ActivityTimelineEvent => ({
    id: `drop:${comment.id}`,
    source: "comment",
    at: new Date(comment.createdAt),
    actor: {
      login: writtenBy(comment),
      avatarUrl: (comment.agent ? comment.agent.image : comment.authorImage) ?? undefined,
    },
    summary: `${writtenBy(comment)} commented on the Drop`,
    selectable: true,
  }))
  return mergeActivity([github, drop], "oldest")
}
