import type { GitHubPullRead } from "#shared/types"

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
