<script setup lang="ts">
import { ReviewDiff } from "vite-hub/ui"
import type { DropComment, GitHubPull, PullDiff } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  comments: DropComment[]
  shown: boolean
}>()
defineSlots<{ comment: (props: { comment: DropComment }) => unknown }>()

const { data, error, refresh } = useApi<PullDiff>(() => `/api/drops/${props.dropId}/github-diff`, {
  key: () => keys.pullDiff(props.dropId, `${props.review.repo}#${props.review.number}`),
  query: computed(() => ({ preview: props.review.preview })),
  lazy: true,
  immediate: props.review.connected,
})
let stale = false
function refreshIfStale() {
  if (!props.shown || !stale || !data.value) return
  stale = false
  void refresh()
}
watch(
  () => props.comments.length,
  () => {
    stale = true
    refreshIfStale()
  },
)
watch(() => props.shown, refreshIfStale)
watch(
  () => props.review.connected,
  (connected) => {
    if (connected && !data.value) void refresh()
  },
)
const connectUrl = computed(() => `/api/github-review/connect?drop=${encodeURIComponent(props.dropId)}`)

const byNumber = computed(() => new Map(props.comments.map((comment) => [comment.n, comment])))
const annotations = computed(() => pullDiffAnnotations(data.value?.comments ?? []))
</script>

<template>
  <div id="drop-diff" class="min-h-0 flex-1 overflow-y-auto p-3">
    <template v-if="!review.connected">
      <p class="px-1 pb-3 text-xs text-muted">Connect your GitHub account once to read the diff here.</p>
      <UiButton block external icon="i-mingcute-github-line" label="Connect GitHub" size="sm" :to="connectUrl" />
    </template>
    <div v-else-if="error" aria-live="polite" class="flex flex-col items-start gap-2 px-1 text-xs text-error">
      <p>{{ errorText(error, "Couldn't load the diff.") }}</p>
      <UiButton label="Try again" size="xs" variant="outline" @click="refresh()" />
    </div>
    <p v-else-if="!data" class="px-1 text-xs text-muted">Loading the diff…</p>
    <p v-else-if="!data.files.length" class="px-1 text-xs text-muted">This pull request changes no files.</p>
    <ReviewDiff v-else :annotations="annotations" :files="data.files">
      <template #chevron><Icon name="i-mingcute-right-line" /></template>
      <template #annotation="{ annotation }">
        <template v-for="n in annotation.metadata as number[]" :key="n">
          <slot v-if="byNumber.get(n)" :comment="byNumber.get(n)!" name="comment" />
        </template>
      </template>
    </ReviewDiff>
  </div>
</template>
