<script setup lang="ts">
// Size the server-rendered dock before the viewer hydrates.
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
await Promise.all([drop, comments])

const detailLink = computed<Pick<DropLink, "link" | "slug" | "from"> | null>(() => {
  const detail = drop.data.value
  if (!detail) return null
  const latest = "latest" in detail && typeof detail.latest === "number" ? detail.latest : detail.versions?.[0]?.version
  if (typeof detail.slug !== "string" || typeof latest !== "number") return null
  const from = "from" in detail && typeof detail.from === "number" ? detail.from : undefined
  return { link: detail.link, slug: detail.slug, ...(from ? { from } : {}) }
})

const fallbackLink = shallowRef<DropLink | null>(null)
const requestFetch = useRequestFetch()
async function resolveFallbackLink() {
  if (detailLink.value) {
    fallbackLink.value = null
    return
  }
  const id = route.params.id
  const v = pinned.value
  const cached = import.meta.client ? await takePrefetched<DropLink>(keys.dropLink(id, v)) : undefined
  const resolved =
    cached ??
    (await requestFetch<DropLink>(`/api/links/${id}`, {
      query: v ? { v } : {},
    }).catch(() => null))
  if (route.params.id === id && pinned.value === v) fallbackLink.value = resolved
}
await resolveFallbackLink()

async function settle() {
  const link = detailLink.value ?? fallbackLink.value
  if (!link || route.path === dropPath(link)) return
  await navigateTo(
    { path: dropPath(link), query: { ...route.query, ...(link.from ? { from: link.from } : {}) } },
    { replace: true },
  )
}
await settle()
watch(
  () => [drop.status.value, detailLink.value, drop.error.value] as const,
  async ([status]) => {
    if (status === "pending") return
    await resolveFallbackLink()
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
  <LazyViewerPresent
    v-if="presenting && drop.data.value"
    :key="`${drop.data.value.id}@${drop.data.value.version}`"
    :drop="drop.data.value"
  />
  <template v-else-if="me">
    <LazyDropViewer v-if="drop.data.value" :key="viewerKey" :drop="drop.data.value" public-view />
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
        <ContentUnavailable :status="drop.error.value?.status ?? 500" :path="here" :waiting-for-review="waiting" />
      </template>
    </WorkspacePanel>
  </template>
  <Workspace v-else-if="drop.data.value">
    <LazyDropViewer :key="viewerKey" :drop="drop.data.value" public-view />
    <LazyShortcutsModal v-if="shortcutsLoaded" />
  </Workspace>
  <ContentUnavailable
    v-else
    class="min-h-dvh"
    :status="drop.error.value?.status ?? 500"
    :path="here"
    :waiting-for-review="waiting"
  />
</template>
