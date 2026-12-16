<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"
import type { PickerCommand, ViewerVariants } from "~/composables/useViewerFrame"

const props = defineProps<{ state: ViewerVariants; version: number }>()
const emit = defineEmits<{ command: [command: PickerCommand, index?: number]; view: [hash: string] }>()
const group = useTemplateRef<HTMLElement>("group")
const shown = computed(() => props.state.variants[props.state.current]!)
const count = computed(() => props.state.variants.length)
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

const touch = useMediaQuery("(pointer: coarse)")
const tool = computed(() => props.state.tool ?? "move")
const zoomItems = computed<DropdownMenuItem[][]>(() => [
  [
    {
      type: "label",
      ui: { label: "font-normal text-muted", itemLabel: "whitespace-normal text-pretty" },
      label: touch.value
        ? `${count.value} items. Tap one to open it. Drag to move around or pinch to zoom.`
        : `${count.value} items. Close this menu, then double-click a name or press 1–9 to open one.`,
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
    v-if="state.canvas"
    ref="group"
    aria-label="Prototype"
    data-review-canvas
    class="flex max-w-full min-w-0 items-center gap-0.5"
    role="group"
  >
    <UiTooltip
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
        <Icon aria-hidden="true" name="i-mingcute-hand-line" />
      </button>
    </UiTooltip>
    <button
      v-if="touch"
      aria-label="Zoom to fit"
      class="inline-flex shrink-0 items-center justify-center"
      type="button"
      @click="emit('command', 'fit')"
    >
      <Icon aria-hidden="true" name="i-mingcute-fullscreen-line" />
    </button>
    <UiDropdownMenu :content="{ side: 'top', sideOffset: 10 }" :items="zoomItems" :ui="{ content: 'w-60' }">
      <button
        :aria-label="`Zoom, ${state.zoom}%`"
        data-review-zoom
        class="inline-flex shrink-0 items-center gap-0.5 tabular-nums"
        type="button"
      >
        <span aria-live="polite">{{ state.zoom }}%</span>
        <Icon aria-hidden="true" name="i-mingcute-down-small-line" />
      </button>
    </UiDropdownMenu>
  </div>
</template>
