<script setup lang="ts">
import "vite-hub/ui/styles/review.css"
import "vite-hub/ui/styles/core.css"
import "~/assets/css/review-dock.css"

import { type DropLink, dropPath } from "#shared/links"
import { isPublic } from "#shared/share"

definePageMeta({
  key: "drop",
  middleware: async (to) => {
    const { data: me } = await useMe()
    if (me.value && to.query.present === undefined) setPageLayout("dashboard")
  },
})

const route = useRoute("d-id-slug")
const { data: me } = await useMe()
const pinned = computed(() => Number(route.query.v) || undefined)
const presenting = computed(() => route.query.present !== undefined)
const { drop, comments } = provideDrop(() => route.params.id, pinned)
if (import.meta.server || route.query.comment) await Promise.all([drop, comments])

const detailLink = computed<Pick<DropLink, "link" | "slug" | "from"> | null>(() => {
  const detail = drop.data.value
  if (!detail) return null
  const latest = "latest" in detail && typeof detail.latest === "number" ? detail.latest : detail.versions?.[0]?.version
  if (typeof detail.slug !== "string" || typeof latest !== "number") return null
  const from = "from" in detail && typeof detail.from === "number" ? detail.from : undefined
  return { link: detail.link, slug: detail.slug, ...(from ? { from } : {}) }
})

const nuxtApp = useNuxtApp()
const requestFetch = useRequestFetch()
async function resolveFallbackLink() {
  const id = route.params.id
  const v = pinned.value
  const cached = import.meta.client ? await takePrefetched<DropLink>(keys.dropLink(id, v)) : undefined
  const resolved =
    cached ??
    (await requestFetch<DropLink>(`/api/links/${id}`, {
      query: v ? { v } : {},
    }).catch(() => null))
  if (route.params.id === id && pinned.value === v) return resolved
}

async function settle() {
  const link = detailLink.value ?? (await resolveFallbackLink())
  if (!link || route.path === dropPath(link)) return
  await nuxtApp.runWithContext(() =>
    navigateTo(
      { path: dropPath(link), query: { ...route.query, ...(link.from ? { from: link.from } : {}) } },
      { replace: true },
    ),
  )
}
if (drop.status.value === "success" || drop.status.value === "error") await settle()
watch(
  () => [drop.status.value, detailLink.value, drop.error.value] as const,
  async ([status]) => {
    if (status !== "success" && status !== "error") return
    await settle()
  },
)
const { loaded: shortcutsLoaded } = useShortcutsModal(() => !me.value && Boolean(drop.data.value) && !presenting.value)
const viewerKey = useViewerKey(() => drop.data.value)
useSeoMeta({ title: () => drop.data.value?.title ?? "Drop", robots: "noindex, nofollow" })
const origin = useRequestURL().origin
const shown = computed(() => (drop.data.value && isPublic(drop.data.value.share) ? drop.data.value : null))
useSeoMeta({
  ogTitle: () => shown.value?.title,
  description: () => shown.value && (shown.value.excerpt ?? "Shared on Drop."),
  ogDescription: () => shown.value && (shown.value.excerpt ?? "Shared on Drop."),
  ogImage: () => shown.value && `${origin}/og/${shown.value.id}.png`,
  ogImageAlt: () => shown.value?.title,
  ogType: () => shown.value && "article",
})
useHeadSafe({
  link: () =>
    ["markdown", "html"].includes(drop.data.value?.kind ?? "")
      ? [
          {
            rel: "alternate",
            type: "text/markdown",
            href: `${route.path}.md${pinned.value ? `?v=${pinned.value}` : ""}`,
          },
        ]
      : [],
})
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
</script>

<template>
  <Suspense v-if="presenting && drop.data.value">
    <LazyViewerPresent :key="`${drop.data.value.id}@${drop.data.value.version}`" :drop="drop.data.value" />
    <template #fallback><p role="status" class="m-auto text-sm text-muted">Loading Drop…</p></template>
  </Suspense>
  <template v-else-if="me">
    <Suspense v-if="drop.data.value">
      <LazyDropViewer :key="viewerKey" :drop="drop.data.value" public-view />
      <template #fallback><p role="status" class="m-auto text-sm text-muted">Loading Drop…</p></template>
    </Suspense>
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
        <p v-else role="status" class="m-auto text-sm text-muted">Loading Drop…</p>
      </template>
    </WorkspacePanel>
  </template>
  <Workspace v-else-if="drop.data.value">
    <Suspense>
      <LazyDropViewer :key="viewerKey" :drop="drop.data.value" public-view />
      <template #fallback><p role="status" class="m-auto text-sm text-muted">Loading Drop…</p></template>
    </Suspense>
    <LazyShortcutsModal v-if="shortcutsLoaded" />
  </Workspace>
  <ContentUnavailable
    v-else-if="drop.error.value"
    class="min-h-dvh"
    :status="drop.error.value.status"
    :path="here"
    :waiting-for-review="waiting"
  />
  <p v-else role="status" class="grid min-h-dvh place-items-center text-sm text-muted">Loading Drop…</p>
</template>
