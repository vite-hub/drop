<script setup lang="ts">
import { PullRequestView } from "vite-hub/ui"
import type { GitHubPull } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  refreshTarget: () => Promise<unknown>
  open: boolean
}>()
const emit = defineEmits<{ sent: []; diff: [] }>()
const read = useGitHubPull(() => props)
const view = computed(() => (read.data.value ? pullRequestProps(read.data.value) : {}))
const problem = computed(
  () =>
    read.data.value?.errors.details?.message ??
    (read.error.value && errorText(read.error.value, "Couldn't load the pull request.")),
)
function sent() {
  emit("sent")
  void read.refresh()
}
</script>

<template>
  <PullRequestView v-bind="view" :loading="read.status.value === 'pending' && !read.data.value" @open="emit('diff')">
    <template #before>
      <ViewerGitHubReview
        :drop-id="dropId"
        :open="open"
        :refresh-target="refreshTarget"
        :review="review"
        @sent="sent"
      />
      <p v-if="problem" aria-live="polite" class="px-5 text-xs text-error">{{ problem }}</p>
    </template>
    <template v-if="read.data.value?.details?.body" #description>
      <MessageMarkdown :body="read.data.value.details.body" :base-url="read.data.value.pull.url" />
    </template>
  </PullRequestView>
</template>
