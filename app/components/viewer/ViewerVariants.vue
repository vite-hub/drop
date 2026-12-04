<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui"
import type { PickerCommand, ViewerVariants } from "~/composables/useViewerFrame"

const props = defineProps<{ state: ViewerVariants; version: number }>()
const emit = defineEmits<{ command: [command: PickerCommand, index?: number]; view: [hash: string] }>()
const group = useTemplateRef<HTMLElement>("group")
const shown = computed(() => props.state.variants[props.state.current]!)
const count = computed(() => props.state.variants.length)
const listOpen = ref(false)
const list = useTemplateRef<HTMLElement>("list")
const name = (variant: ViewerVariants["variants"][number]) => variant.label || variant.id
function pick(index: number | "canvas") {
  listOpen.value = false
  if (index === "canvas") emit("command", "canvas")
  else emit("command", "show", index)
}
function focusCurrent(event: Event) {
  event.preventDefault()
  list.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
function onListKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
  const digit = /^[1-9]$/.test(event.key)
  if (!digit && event.key !== "Escape") return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat) return
  if (!digit) pick("canvas")
  else if (Number(event.key) <= count.value) pick(Number(event.key) - 1)
}

const named = () => props.state.variants.findIndex((variant) => variant.id && `#${variant.id}` === location.hash)
const viewed = () => location.hash.startsWith("#@")
const viewHere = () => canvasViewOn(location.hash, props.version)
let opened = false
watch(
  () => props.state,
  (state) => {
    if (!opened) {
      opened = true
      const at = named()
      if (at >= 0 && (state.canvas || at !== state.current)) return emit("command", "show", at)
      const view = viewHere()
      if (view) return emit("view", view)
    }
    if (!state.canvas && shown.value.id) {
      if (location.hash !== `#${shown.value.id}`) history.replaceState(history.state, "", `#${shown.value.id}`)
    } else if (state.canvas && state.view) {
      const hash = new URL(canvasViewHash(state.view, props.version), location.href).hash
      if (location.hash !== hash) history.replaceState(history.state, "", hash)
    } else if (state.canvas && (named() >= 0 || viewed()))
      history.replaceState(history.state, "", location.pathname + location.search)
  },
  { immediate: true },
)

useEventListener("hashchange", () => {
  const at = named()
  const view = viewHere()
  if (at >= 0) emit("command", "show", at)
  else if (view) emit("view", view)
})

let navigating = false
let clicked: EventTarget | null = null
useEventListener("keydown", (event: KeyboardEvent) => (navigating = /^(Tab|Arrow)/.test(event.key)), { capture: true })
useEventListener("pointerdown", () => (navigating = false), { capture: true })
useEventListener("focusin", (event: FocusEvent) => {
  clicked = !navigating && event.target instanceof HTMLButtonElement ? event.target : null
})
useEventListener("keydown", (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target
  const inBar = target instanceof Node && Boolean(group.value?.contains(target))
  if (event.key === " " && props.state.canvas && (target === document.body || target === clicked)) {
    if (!holding) emit("command", "hold")
    holding = true
    return event.preventDefault()
  }
  if (target !== document.body && !inBar) return
  const n = Number(event.key)
  if (/^[1-9]$/.test(event.key) && n <= count.value) emit("command", "show", n - 1)
  else if (props.state.canvas) return
  else if (event.key === "ArrowLeft") emit("command", "prev")
  else if (event.key === "ArrowRight") emit("command", "next")
  else if (event.key === "Escape" && inBar) emit("command", "canvas")
  else return
  event.preventDefault()
})

let holding = false
const release = () => {
  if (holding) emit("command", "release")
  holding = false
}
useEventListener(
  "keyup",
  (event: KeyboardEvent) => {
    if (!holding || (event.key !== " " && event.key !== "Meta")) return
    if (event.key === " ") event.preventDefault()
    release()
  },
  { capture: true },
)
useEventListener("blur", release)
useEventListener(document, "visibilitychange", () => document.hidden && release())
onBeforeUnmount(release)

const tool = computed(() => props.state.tool ?? "move")
const zoomItems = computed<DropdownMenuItem[][]>(() => [
  [
    {
      type: "label",
      ui: { label: "font-normal text-muted", itemLabel: "whitespace-normal text-pretty" },
      label: `${count.value} items. Close this menu, then double-click a name or press 1–9 to open one.`,
    },
    { label: "Zoom in", icon: "i-mingcute-zoom-in-line", kbds: ["+"], onSelect: () => emit("command", "zoom-in") },
    { label: "Zoom out", icon: "i-mingcute-zoom-out-line", kbds: ["−"], onSelect: () => emit("command", "zoom-out") },
    { label: "Zoom to fit", kbds: ["shift", "1"], onSelect: () => emit("command", "fit") },
    { label: "Zoom to 100%", kbds: ["0"], onSelect: () => emit("command", "reset") },
    { label: "Reset layout", onSelect: () => emit("command", "layout") },
  ],
  [
    {
      type: "checkbox",
      label: "Hand tool",
      kbds: ["H"],
      checked: tool.value === "hand",
      onSelect: () => emit("command", tool.value === "hand" ? "move" : "hand"),
    },
  ],
])
</script>

<template>
  <div
    ref="group"
    aria-label="Prototype"
    :data-review-canvas="state.canvas || undefined"
    class="flex max-w-full min-w-0 items-center gap-0.5"
    role="group"
  >
    <template v-if="state.canvas">
      <UTooltip
        v-if="tool === 'hand'"
        :content="{ side: 'top', sideOffset: 8 }"
        :kbds="['V']"
        text="Hand: drag anywhere to pan. Press to put it down"
      >
        <button
          aria-keyshortcuts="H"
          aria-label="Hand"
          aria-pressed="true"
          data-review-hand
          class="inline-flex shrink-0 items-center"
          type="button"
          @click="emit('command', 'move')"
        >
          <UIcon aria-hidden="true" name="i-mingcute-hand-line" />
        </button>
      </UTooltip>
      <UDropdownMenu :content="{ side: 'top', sideOffset: 10 }" :items="zoomItems" :ui="{ content: 'w-60' }">
        <button
          :aria-label="`Zoom, ${state.zoom}%`"
          data-review-zoom
          class="inline-flex shrink-0 items-center gap-0.5 tabular-nums"
          type="button"
        >
          <span aria-live="polite">{{ state.zoom }}%</span>
          <UIcon aria-hidden="true" name="i-mingcute-down-small-line" />
        </button>
      </UDropdownMenu>
    </template>
    <template v-else>
      <UPopover
        v-model:open="listOpen"
        :content="{ align: 'center', side: 'top', sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent }"
        :ui="{ content: 'w-[min(22rem,calc(100vw-1rem))] max-h-[min(30rem,70dvh)] overflow-y-auto overscroll-contain' }"
      >
        <button
          :aria-label="`${name(shown)}, ${state.current + 1} of ${count}. ${listOpen ? 'Hide' : 'Show'} every item`"
          class="variant-count inline-flex max-w-[32ch] min-w-0 shrink items-center gap-1.5"
          data-variant-count
          :title="shown.note || undefined"
          type="button"
        >
          <span aria-live="polite" class="min-w-0 truncate">{{ name(shown) }}</span>
          <span class="shrink-0 text-muted tabular-nums">{{ state.current + 1 }}&nbsp;/ {{ count }}</span>
        </button>
        <template #content>
          <nav ref="list" aria-label="Items" class="p-1" @keydown="onListKey">
            <ol class="grid gap-px">
              <li v-for="(variant, index) in state.variants" :key="variant.id || index">
                <button
                  :aria-current="index === state.current ? 'page' : undefined"
                  class="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset aria-[current=page]:bg-accented/70"
                  type="button"
                  @click="pick(index)"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-medium text-highlighted">{{ name(variant) }}</span>
                    <span v-if="variant.note" class="line-clamp-2 text-xs text-muted">{{ variant.note }}</span>
                  </span>
                  <UKbd v-if="index < 9" class="mt-0.5 shrink-0" :value="String(index + 1)" />
                </button>
              </li>
            </ol>
            <div class="mt-1 border-t border-default pt-1">
              <button
                class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset"
                type="button"
                @click="pick('canvas')"
              >
                <UIcon aria-hidden="true" class="size-4 shrink-0" name="i-mingcute-layout-grid-line" />
                <span class="flex-1">Canvas, every item side by side</span>
                <UKbd class="shrink-0" value="Esc" />
              </button>
            </div>
          </nav>
        </template>
      </UPopover>
      <UTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['→']" text="Next">
        <button
          aria-keyshortcuts="ArrowRight"
          aria-label="Next"
          class="variant-arrow inline-flex shrink-0 items-center"
          type="button"
          @click="emit('command', 'next')"
        >
          <UIcon aria-hidden="true" name="i-mingcute-down-line" />
        </button>
      </UTooltip>
      <UTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['←']" text="Previous">
        <button
          aria-keyshortcuts="ArrowLeft"
          aria-label="Previous"
          class="variant-arrow inline-flex shrink-0 items-center"
          type="button"
          @click="emit('command', 'prev')"
        >
          <UIcon aria-hidden="true" name="i-mingcute-up-line" />
        </button>
      </UTooltip>
    </template>
  </div>
</template>

<style scoped>
.variant-count.variant-count {
  color: var(--ui-text-highlighted);
}

.variant-arrow.variant-arrow {
  width: 24px;
  min-width: 24px;
  padding: 0;
  justify-content: center;
}

@media (pointer: coarse) {
  .variant-arrow.variant-arrow {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
}
</style>
