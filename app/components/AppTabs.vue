<script setup lang="ts">
import type { AppKey } from "#shared/app-keys"

const router = useRouter()
const { tabs, active, select, open, close, press } = useAppTabs()
const list = useTemplateRef<HTMLElement>("list")

watch(
  active,
  () => list.value?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }),
  { flush: "post" },
)

function linkedPage(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null
  if (!link || event.defaultPrevented || link.origin !== location.origin || link.hasAttribute("download")) return null
  if (/\.\w+$/.test(link.pathname)) return null
  const path = link.pathname + link.search + link.hash
  return router.resolve(path).matched.length ? { link, path } : null
}
function openLinkInTab(event: MouseEvent) {
  const background = event.button === 1 || (usesCommandKey() ? event.metaKey : event.ctrlKey)
  if (event.button > 1) return
  const page = linkedPage(event)
  if (!page || (!background && page.link.target !== "_blank")) return
  event.preventDefault()
  const title = page.link.dataset.title ?? page.link.textContent.trim()
  open(page.path, { title: title || undefined, background: background && !event.shiftKey })
}
useEventListener(document, ["click", "auxclick"], openLinkInTab)

function keyOf(event: KeyboardEvent): AppKey | undefined {
  if (event.key === "Tab" && event.ctrlKey) return event.shiftKey ? "previous_tab" : "next_tab"
  if (event.shiftKey || !(usesCommandKey() ? event.metaKey : event.ctrlKey)) return
  const pressed = event.key.toLowerCase()
  if (pressed === "t") return "new_tab"
  if (pressed === "w") return "close_tab"
}
function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey) return
  const key = keyOf(event)
  if (key && press(key)) event.preventDefault()
}
useEventListener(document, "keydown", onKey)
</script>

<template>
  <nav aria-label="Open tabs" class="flex h-full min-w-0 items-center gap-1 px-2">
    <ul ref="list" class="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
      <li
        v-for="tab in tabs"
        :key="tab.id"
        class="group relative flex h-7 w-48 min-w-24 shrink items-center rounded-md text-xs font-medium transition-colors"
        :class="
          tab.id === active
            ? 'bg-default text-highlighted shadow-xs ring ring-default'
            : 'text-muted hover:bg-accented/60'
        "
        @auxclick.prevent.stop="$event.button === 1 && close(tab.id)"
      >
        <a
          :aria-current="tab.id === active ? 'page' : undefined"
          class="min-w-0 flex-1 truncate rounded-md py-1.5 pr-1 pl-2.5 focus-visible:outline-2"
          draggable="false"
          :href="tab.path"
          :title="tab.title"
          @click.prevent.stop="select(tab.id)"
          >{{ tab.title }}</a
        >
        <button
          v-if="tabs.length > 1"
          :aria-label="`Close ${tab.title}`"
          class="mr-1 grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-dimmed hover:bg-accented hover:text-highlighted focus-visible:opacity-100 pointer-fine:group-hover:opacity-100"
          :class="tab.id !== active && 'pointer-fine:opacity-0'"
          type="button"
          @click="close(tab.id)"
        >
          <Icon name="i-mingcute-close-line" class="size-3.5" />
        </button>
      </li>
    </ul>
    <UiTooltip :kbds="['meta', 't']" text="New tab">
      <UiButton aria-label="New tab" icon="i-mingcute-add-line" size="xs" variant="ghost" @click="open()" />
    </UiTooltip>
  </nav>
</template>
