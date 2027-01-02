<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { dropPath } from "#shared/links"

type FolderComment = {
  id: string
  n: number
  drop: { id: string; title: string; link: string; slug: string; version?: number; linked?: true }
  author: { name: string; image: string | null }
  body: string
  createdAt: number
}

const props = defineProps<{ folder: string; publicView?: boolean }>()
const { data } = useApi<{ comments: FolderComment[] }>(() => `/api/drops/${props.folder}/folder-comments`, {
  key: () => `folder-comments:${props.folder}`,
  server: false,
})
const comments = computed(() => data.value?.comments ?? [])
const to = (comment: FolderComment) => {
  const base = props.publicView ? dropPath(comment.drop) : `/drops/${comment.drop.id}`
  const params = new URLSearchParams({ in: props.folder, comment: String(comment.n) })
  if (comment.drop.version !== undefined) params.set("v", String(comment.drop.version))
  return `${base}?${params}`
}
</script>

<template>
  <section v-if="comments.length" aria-label="Open comments in this folder" class="mt-6" data-folder-comments>
    <h2 class="mb-1.5 flex items-baseline gap-2 border-b border-default pb-1.5 text-xs text-dimmed">
      <span class="label-mono">Open comments</span>
      <span class="tabular-nums">{{ comments.length }}</span>
      <span class="ml-auto">They stay on each drop</span>
    </h2>
    <ul class="-mx-2 flex flex-col gap-px">
      <li v-for="comment in comments" :key="comment.id">
        <NuxtLink
          class="flex items-start gap-3 rounded-md px-2 py-1.5 outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inverted"
          :to="to(comment)"
        >
          <UiAvatar :alt="comment.author.name" size="2xs" :src="comment.author.image ?? undefined" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm text-highlighted">{{ comment.body }}</span>
            <span class="block truncate text-xs text-muted">
              {{ comment.author.name }} on {{ comment.drop.title }} #{{ comment.n }}
            </span>
          </span>
          <RelativeTime class="shrink-0 text-xs text-muted tabular-nums" format="short" :at="comment.createdAt" />
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
