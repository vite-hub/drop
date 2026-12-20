<script setup lang="ts">
import { ActivityTimeline } from "vite-hub/ui"
import type { DropComment, GitHubPull } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  comments: DropComment[]
  open: boolean
}>()
const emit = defineEmits<{ select: [comment: DropComment] }>()
const read = useGitHubPull(() => props)
const events = computed(() => pullTimeline(read.data.value?.events, props.comments))
const problem = computed(
  () =>
    read.data.value?.errors.events?.message ??
    (read.error.value && errorText(read.error.value, "Couldn't load the timeline.")),
)
function select({ item }: { item: { id: string } }) {
  const comment = props.comments.find(({ id }) => `drop:${id}` === item.id)
  if (comment) emit("select", comment)
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto p-4">
    <p v-if="problem" aria-live="polite" class="pb-3 text-xs text-error">{{ problem }}</p>
    <ActivityTimeline
      empty-label="Nothing has happened on this pull request yet."
      :events="events"
      :loading="read.status.value === 'pending' && !read.data.value"
      order="oldest"
      @select="select"
    />
  </div>
</template>
