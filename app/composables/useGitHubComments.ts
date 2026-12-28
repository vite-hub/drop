import type { CommentSubject } from "vite-hub/comments/client"
import type { GitHubComment, GitHubPullRead } from "#shared/types"
import { githubThread, githubThreadOf } from "#shared/github-threads"

type Change = { action: "reply"; body: string; thread?: string } | { action: "resolve" | "reopen"; thread: string }

function useGitHubComments(options: {
  dropId: () => string
  linked: () => boolean
  preview: () => string | undefined
  subject: () => CommentSubject
}) {
  const { data: me } = useMe()
  const { data, execute } = useApi<Pick<GitHubPullRead, "comments"> | null>(
    () => `/api/drops/${options.dropId()}/github-pull`,
    {
      key: () => keys.pullComments(options.dropId(), options.preview()),
      query: computed(() => ({ view: "comments", preview: options.preview() })),
      default: () => null,
      immediate: options.linked(),
      server: false,
    },
  )
  watch(options.linked, (linked) => linked && execute())
  const comments = shallowRef<GitHubComment[]>([])
  watch(data, (read) => (comments.value = read?.comments ?? []), { immediate: true })
  const subject = computed(options.subject)

  const send = (change: Change) =>
    $fetch<{ id: string }>(`/api/drops/${options.dropId()}/github-thread`, {
      method: "POST",
      body: { preview: options.preview(), change },
    })
  function patch(id: string, change: (comment: GitHubComment) => GitHubComment) {
    comments.value = comments.value.map((comment) => (comment.id === id ? change(comment) : comment))
    return githubThread(
      comments.value.find((comment) => comment.id === id)!,
      subject.value,
    )
  }

  return {
    linked: computed(options.linked),
    comments,
    threads: computed(() => comments.value.map((comment) => githubThread(comment, subject.value))),
    async reply(id: string, body: string) {
      const comment = comments.value.find((item) => item.id === id)
      const user = me.value
      if (!comment || !user) throw new Error("This comment is gone.")
      const { id: posted } = await send({
        action: "reply",
        body,
        ...(comment.kind === "page" ? {} : { thread: githubThreadOf(id) }),
      })
      const reply = { id: posted, body, authorId: user.id, authorName: user.name, authorImage: user.image ?? null }
      return patch(id, (item) => ({ ...item, replies: [...item.replies, { ...reply, createdAt: Date.now() }] }))
    },
    async resolve(id: string, resolved: boolean) {
      await send({ action: resolved ? "resolve" : "reopen", thread: githubThreadOf(id) })
      return patch(id, (item) => ({ ...item, resolved }))
    },
  }
}

export const [provideGitHubComments, injectGitHubComments] = createInjectionState(useGitHubComments)
