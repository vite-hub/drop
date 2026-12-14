import { isSitePattern, previewOrigin, REVIEW_COMMIT, REVIEW_PR, reviewQuery, sitePageUrl } from "#shared/review"
import type { DropComment, DropDetail } from "#shared/types"

export function useSitePreview(drop: Ref<DropDetail>, all: Ref<DropComment[]>) {
  const route = useRoute()
  const setQuery = useSetQuery()
  const site = computed(() => drop.value.siteUrl!)
  const pattern = computed(() => isSitePattern(site.value))
  const linked = computed(() => {
    const n = Number(route.query.comment)
    const comment = n && all.value.find((item) => item.n === n)
    if (!comment) return
    const url = sitePageUrl(site.value, comment.page)
    if (url) return { url, build: comment.build }
  })
  const requested = computed(() => {
    const label = textValue(route.query.preview)
    const origin = pattern.value
      ? route.query.preview === undefined
        ? linked.value?.url.origin
        : previewOrigin(site.value, label ?? "")
      : site.value
    if (!origin) return
    if (linked.value?.url.origin === origin) return linked.value.url
    const path = textValue(route.query.path)
    return new URL(origin + (path?.startsWith("/") ? path : "/"))
  })
  const initialLocation = shallowRef<URL>()
  watch(
    () => requested.value?.href,
    () => (initialLocation.value = undefined),
    { flush: "sync" },
  )
  const address = computed(() => initialLocation.value ?? requested.value)
  function followInitialLocation(url: URL) {
    if (url.origin === requested.value?.origin) initialLocation.value = url
  }
  const page = computed(() => {
    const url = address.value
    if (url) return pattern.value ? url.href : url.pathname + url.search + url.hash
  })

  function scoped(comments: DropComment[]) {
    const origin = address.value?.origin
    if (!pattern.value || !origin) return comments
    const prefix = `${origin}/`
    return comments.filter((item) => item.page?.startsWith(prefix))
  }

  const revision = computed(() => {
    const saved = linked.value?.url.origin === address.value?.origin ? linked.value?.build : undefined
    const pr = textValue(route.query.pr)
    const commit = textValue(route.query.commit)
    const pull = pattern.value ? undefined : drop.value.githubReview?.number.toString()
    return {
      pr: saved?.pr ?? (pr && REVIEW_PR.test(pr) ? pr : pull),
      commit: saved?.commit ?? (commit && REVIEW_COMMIT.test(commit) ? commit : undefined),
    }
  })
  const liveCommit = ref<string>()
  function currentBuild() {
    const { pr, commit } = revision.value
    if (pr || commit || liveCommit.value) return { pr, commit: liveCommit.value ?? commit }
  }
  function identify(commit: string) {
    liveCommit.value = commit
    if (!revision.value.commit) void setQuery({ commit })
  }
  const build = computed(() => {
    const { pr, commit } = revision.value
    const changed = commit && liveCommit.value && !liveCommit.value.startsWith(commit.toLowerCase())
    return [pr && `PR #${pr}`, commit?.slice(0, 7), changed && `now ${liveCommit.value?.slice(0, 7)}`]
      .filter(Boolean)
      .join(" · ")
  })

  function select(url?: URL, comment?: DropComment) {
    const query = url && reviewQuery(site.value, url)
    const switching = url?.origin !== address.value?.origin
    if (switching) liveCommit.value = undefined
    if (url?.href === requested.value?.href) initialLocation.value = undefined
    void setQuery({
      preview: query?.get("preview") ?? undefined,
      path: query?.get("path") ?? undefined,
      comment: comment?.n,
      ...(Number(route.query.comment) !== comment?.n && { reply: undefined }),
      ...(switching && { pr: undefined, commit: undefined }),
      ...comment?.build,
    })
  }
  function link(base: string, comment?: DropComment) {
    const target = comment ? sitePageUrl(site.value, comment.page) : address.value
    const url = new URL(base)
    if (target) {
      for (const [key, value] of reviewQuery(site.value, target)) url.searchParams.set(key, value)
      const source =
        comment?.build ??
        (target.origin === address.value?.origin ? (comment ? revision.value : currentBuild()) : undefined)
      if (source?.pr) url.searchParams.set("pr", source.pr)
      if (source?.commit) url.searchParams.set("commit", source.commit)
    }
    if (comment?.n) url.searchParams.set("comment", String(comment.n))
    return url.href
  }
  return { address, build, page, scoped, select, followInitialLocation, link, identify, currentBuild }
}
