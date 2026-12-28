<script setup lang="ts">
// Size the server-rendered dock before the viewer hydrates.
import "vite-hub/ui/styles/review.css"
import "vite-hub/ui/styles/core.css"
import "~/assets/css/review-dock.css"

definePageMeta({ key: "drop" })
const route = useRoute("drops-id")
const { drop, comments } = provideDrop(
  () => route.params.id,
  () => Number(route.query.v) || undefined,
)
await Promise.all([drop, comments])
const viewerKey = useViewerKey(() => drop.data.value)
useSeoMeta({ title: () => drop.data.value?.title ?? "Drop" })
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
</script>

<template>
  <LazyDropViewer v-if="drop.data.value" :key="viewerKey" :drop="drop.data.value" />
  <WorkspacePanel v-else id="drop-missing">
    <template #header>
      <WorkspaceNavbar :ui="{ root: 'h-12 gap-2 px-2 sm:px-3' }">
        <template #left>
          <SidebarExpand />
          <UiButton
            aria-label="Back to drops"
            icon="i-mingcute-arrow-left-line"
            size="sm"
            variant="ghost"
            to="/drops"
          />
        </template>
      </WorkspaceNavbar>
    </template>
    <template #body>
      <ContentUnavailable
        v-if="drop.error.value"
        :status="drop.error.value.status"
        :path="here"
        :waiting-for-review="waiting"
      />
      <p v-else class="m-auto text-sm text-muted">Loading…</p>
    </template>
  </WorkspacePanel>
</template>
