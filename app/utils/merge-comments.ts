import type { CommentThread } from "vite-hub/comments/client"
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- test/viewer/github-comments.test.mjs imports this file outside Nuxt
import { computed, type ComputedRef, type Ref } from "vue"
import type { GitHubComment } from "#shared/types"

export interface GitHubSide {
  threads: Readonly<Ref<CommentThread[]>>
  comments: Readonly<Ref<GitHubComment[]>>
  reply: (id: string, body: string) => Promise<CommentThread>
  resolve: (id: string, resolved: boolean) => Promise<CommentThread>
}

interface Own {
  counts: Readonly<Ref<{ open: number; resolved: number }>>
  reply: (id: string, body: string, ...rest: never[]) => Promise<CommentThread>
  resolve: (id: string) => Promise<CommentThread>
  reopen: (id: string) => Promise<CommentThread>
}

export function mergeComments<S extends Own>(
  state: S,
  own: Readonly<Ref<CommentThread[]>>,
  github: GitHubSide,
  active: Readonly<Ref<string[]>>,
) {
  const threads = computed(() => [
    ...(active.value.includes("drop") ? own.value : []),
    ...(active.value.includes("github") ? github.threads.value : []),
  ])
  const count = (status: CommentThread["status"]) => threads.value.filter((thread) => thread.status === status).length
  const mine = (id: string) => github.comments.value.some((comment) => comment.id === id)
  const merged: S & { threads: ComputedRef<CommentThread[]> } = {
    ...state,
    threads,
    counts: computed(() => ({ open: count("open"), resolved: count("resolved") })),
    reply: (id: string, body: string, ...rest: never[]) =>
      mine(id) ? github.reply(id, body) : state.reply(id, body, ...rest),
    resolve: (id: string) => (mine(id) ? github.resolve(id, true) : state.resolve(id)),
    reopen: (id: string) => (mine(id) ? github.resolve(id, false) : state.reopen(id)),
  }
  return merged
}
