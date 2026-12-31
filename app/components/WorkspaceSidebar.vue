<script setup lang="ts">
import type { SidebarNav } from "~/composables/usePreferences"
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from "reka-ui"
defineProps<{ docs?: boolean }>()
const open = useMobileSidebar()
const collapsed = useSidebarCollapsed()
const inboxOpen = useInboxSidebarOpen()
const { hidden } = useSidebarHidden()
const settings = useCookie<SidebarNav>("drop-sidebar-nav", {
  default: () => ({ size: 15, collapsed: false }),
  maxAge: 31536000,
})
const savedInboxOpen = useCookie<boolean>("drop-inbox-sidebar-open", { maxAge: 31536000 })
watch(inboxOpen, (value) => {
  savedInboxOpen.value = value
})
const width = computed({
  get: () => settings.value.size || 15,
  set: (size) => {
    settings.value = { ...settings.value, size }
  },
})
watch(collapsed, (value) => {
  settings.value = { ...settings.value, collapsed: value }
})
const [DefineNav, Nav] = createReusableTemplate()
const mounted = useMounted()
const wide = useMediaQuery("(min-width: 64rem)")
watch(wide, (value) => {
  if (value) open.value = false
})
</script>
<template>
  <DefineNav>
    <div class="flex h-12 shrink-0 items-center gap-1.5 border-b border-default px-4"><slot name="header" /></div>
    <div class="flex min-h-0 flex-1 flex-col p-2"><slot /></div>
    <div class="flex shrink-0 flex-col gap-0.5 border-t border-default p-2"><slot name="footer" /></div>
  </DefineNav>
  <aside
    v-if="(docs || !hidden) && !open && (!mounted || wide)"
    class="relative hidden shrink-0 flex-col border-r border-default bg-muted lg:flex"
    :style="{ width: width + 'rem' }"
  >
    <Nav /><WorkspaceResize v-model="width" label="Resize sidebar" :min="12" :max="20" />
  </aside>
  <DialogRoot v-model:open="open"
    ><DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-black/40" />
      <DialogContent
        :aria-describedby="undefined"
        class="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,90vw)] flex-col bg-muted shadow-lg outline-none"
        ><DialogTitle class="sr-only">Navigation</DialogTitle><Nav
      /></DialogContent> </DialogPortal
  ></DialogRoot>
</template>
