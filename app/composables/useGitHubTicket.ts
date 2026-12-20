import type { GitHubPull, PullTicket } from "#shared/types"

type Source = { dropId: string; review: GitHubPull & { connected: boolean; preview?: string } }

export function useGitHubTicket(source: () => Source | undefined) {
  const read = useApi<{ ticket: PullTicket | null }>(() => `/api/drops/${source()?.dropId}/github-ticket`, {
    key: () => keys.pullTicket(source()?.dropId ?? "", `${source()?.review.repo}#${source()?.review.number}`),
    query: computed(() => ({ preview: source()?.review.preview })),
    lazy: true,
    server: false,
    immediate: false,
  })
  watch(
    () => source()?.review.connected,
    (connected) => connected && void read.refresh(),
    { immediate: true },
  )
  return read
}
