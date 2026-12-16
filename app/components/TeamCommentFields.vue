<script setup lang="ts">
import type { CommentFields } from "#shared/comment-fields"

const { team, runs, url = undefined } = defineProps<{ team: string; runs: boolean; url?: string }>()
const { data, status } = useAsyncData(
  () => `comment-fields:${team}`,
  () => $fetch<{ schema: CommentFields | null }>(`/api/comment-fields/${encodeURIComponent(team)}`),
  { server: false },
)
const count = computed(() => Object.keys(data.value?.schema?.properties ?? {}).length)
</script>

<template>
  <section v-if="status === 'success' && (runs || count)" aria-labelledby="team-comment-fields">
    <h2 id="team-comment-fields" class="mb-2 text-sm font-medium text-highlighted">Comment fields</h2>
    <div class="flex flex-wrap items-center gap-3 rounded-lg border border-default px-4 py-3 text-sm">
      <div class="min-w-0 flex-1">
        <p class="font-medium text-highlighted">
          {{ count ? `${count} ${count === 1 ? "field" : "fields"}` : "No fields yet" }}
        </p>
        <p class="text-xs text-muted">
          What people fill in when they start a comment on one of the team's site reviews.
        </p>
      </div>
      <UiButton
        v-if="runs && url"
        :to="url"
        target="_blank"
        label="Edit in Console"
        color="neutral"
        size="sm"
        variant="outline"
      />
    </div>
  </section>
</template>
