<script setup lang="ts">
import { ReviewDiff } from "vite-hub/ui"
import type { DropComment, GitHubPull, PullDiff } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { preview?: string }
  comments: DropComment[]
}>()
defineSlots<{ comment: (props: { comment: DropComment }) => unknown }>()

const { data, error, refresh } = useApi<PullDiff>(() => `/api/drops/${props.dropId}/github-diff`, {
  key: () => keys.pullDiff(props.dropId, `${props.review.repo}#${props.review.number}`),
  query: computed(() => ({ preview: props.review.preview })),
  lazy: true,
})
watch(
  () => props.comments.length,
  () => refresh(),
)

const byNumber = computed(() => new Map(props.comments.map((comment) => [comment.n, comment])))
const annotations = computed(() => pullDiffAnnotations(data.value?.comments ?? []))
</script>

<template>
  <div id="drop-diff" class="min-h-0 flex-1 overflow-y-auto p-3">
    <div v-if="error" aria-live="polite" class="flex flex-col items-start gap-2 px-1 text-xs text-error">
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
