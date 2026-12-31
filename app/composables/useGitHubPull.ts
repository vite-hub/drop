import type { GitHubPull, GitHubPullRead } from "#shared/types"

type Source = { dropId: string; review: GitHubPull & { connected: boolean; preview?: string }; open: boolean }

export function useGitHubPull(source: () => Source) {
  const read = useApi<GitHubPullRead>(() => `/api/drops/${source().dropId}/github-pull`, {
    key: () => keys.pullRead(source().dropId, `${source().review.repo}#${source().review.number}`),
    query: computed(() => ({ view: "review", preview: source().review.preview })),
    lazy: true,
    server: false,
    immediate: false,
  })
  watch(
    () => source().review.connected && source().open,
    (wanted) => wanted && !read.data.value && void read.refresh(),
    { immediate: true },
  )
  return read
}
