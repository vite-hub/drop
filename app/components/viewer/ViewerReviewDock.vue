<script setup lang="ts">
defineOptions({ inheritAttrs: false })
const props = defineProps<{
  editing?: boolean
  open: boolean
  label: string
  heading: "row" | "none"
  title?: string
  overlay?: boolean
  settle?: () => Promise<void>
  folded?: boolean
  handleLabel?: string
  keepFocus?: boolean
  docked?: boolean
  phoneBar?: boolean
  bare?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const peek = defineModel<boolean>("peek", { default: false })
useHead({ htmlAttrs: { "data-vitehub-pill": "mark" } })
const keyboard = useKeyboardOpen()
const hideTools = computed(() => keyboard.value && (!props.editing || props.open))
const root = useTemplateRef<HTMLElement>("root")
const panel = useTemplateRef<HTMLElement>("panel")
const place = useTemplateRef<HTMLElement>("place")
const pill = useTemplateRef<HTMLElement>("toolbar")
const bar = useTemplateRef<HTMLElement>("bar")
const toolbar = computed(() => (props.docked && props.bare ? bar.value : pill.value))
const tabs = useTemplateRef<HTMLElement>("tabs")
const tabChildren = shallowRef<HTMLElement[]>([])
const OPEN_CARD = '[data-page-tab][data-state="open"], [data-decision]:not([data-collapsed], [data-full])'
function measureCardRoom(card: HTMLElement | undefined): string | null {
  const dock = root.value
  const container = tabs.value
  const tools = place.value
  if (!dock || !container || !tools || !card?.getClientRects().length) return null
  const gap = Number.parseFloat(getComputedStyle(dock).rowGap)
  const tabsHeight = container.offsetHeight - card.offsetHeight - Number.parseFloat(getComputedStyle(card).marginTop)
  const room =
    dock.offsetTop + dock.offsetHeight - tabsHeight - (hideTools.value ? hiddenAbove : tools.offsetHeight + gap)
  return `${room}px`
}
let hiddenAbove = 0
watch(keyboard, (up, _, cleanup) => {
  const viewport = window.visualViewport
  const dock = root.value
  if (!up || !viewport || !dock) return
  const sync = () => {
    const frame = dock.offsetParent?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }
    const covered = frame.bottom - viewport.offsetTop - viewport.height
    dock.style.setProperty("--review-keyboard-inset", `${Math.max(0, covered)}px`)
    hiddenAbove = Math.max(0, viewport.offsetTop - frame.top)
    updateTabJoins()
  }
  sync()
  const stop = useEventListener(viewport, ["resize", "scroll"], sync)
  cleanup(() => {
    stop()
    hiddenAbove = 0
    dock.style.removeProperty("--review-keyboard-inset")
  })
})
function updateTabJoins() {
  const container = tabs.value
  if (!container) return
  const children = tabChildren.value
  const open = children.find((child) => child.matches(OPEN_CARD))

  const cardRoom = measureCardRoom(open)
  const card = open?.getBoundingClientRect()
  const onCard = Boolean(card?.height)
  const restEdge = onCard
    ? card!.top - Number.parseFloat(getComputedStyle(container).rowGap)
    : container.getBoundingClientRect().bottom
  const visible = children.flatMap((child) => {
    const tab = child.matches('[data-page-tab]:is([data-state="hint"], [data-state="count"])')
      ? child.querySelector(".page-tab")
      : child.matches("[data-decision][data-collapsed], [data-items-tab]")
        ? child
        : null
    if (!tab) return []
    const box = tab.getBoundingClientRect()
    const lineBottom = box.bottom + Number.parseFloat(getComputedStyle(tab).marginBottom)
    return box.width ? [{ child, box, lineBottom }] : []
  })
  const resting = new Set(
    visible.filter(({ lineBottom }) => Math.abs(lineBottom - restEdge) < 0.5).map(({ child }) => child),
  )
  const joinedLeft = new Set<Element>()
  const joinedRight = new Set<Element>()
  for (let index = 1; index < visible.length; index++) {
    const left = visible[index - 1]!
    const right = visible[index]!
    if (Math.abs(left.lineBottom - right.lineBottom) < 0.5 && Math.abs(left.box.right - right.box.left) < 1.5) {
      joinedRight.add(left.child)
      joinedLeft.add(right.child)
    }
  }

  if (cardRoom !== null && container.style.getPropertyValue("--review-card-room") !== cardRoom)
    container.style.setProperty("--review-card-room", cardRoom)
  for (const child of children) {
    child.toggleAttribute("data-toolbar-row", !onCard && resting.has(child))
    child.toggleAttribute("data-card-row", onCard && resting.has(child))
    child.toggleAttribute("data-joined-left", joinedLeft.has(child))
    child.toggleAttribute("data-joined-right", joinedRight.has(child))
  }
}
function syncTabChildren() {
  tabChildren.value = Array.from(tabs.value?.children ?? []).filter((child) => child instanceof HTMLElement)
  updateTabJoins()
}
watch(tabs, syncTabChildren, { flush: "post" })
useResizeObserver(
  () => {
    const parent = root.value?.offsetParent
    return [tabs.value, place.value, parent && parent instanceof HTMLElement ? parent : null, ...tabChildren.value]
  },
  updateTabJoins,
  { box: "border-box" },
)
useMutationObserver(
  tabs,
  (records) => {
    const container = tabs.value
    if (records.some(({ type, target }) => type === "childList" && target === container)) syncTabChildren()
    else if (records.some(({ type, target }) => type === "attributes" && target.parentNode === container))
      updateTabJoins()
  },
  { subtree: true, childList: true, attributeFilter: ["data-collapsed", "data-state"] },
)
const { top, update } = useElementBounding(toolbar)
const { height: viewportHeight } = useWindowSize()
watch([viewportHeight, keyboard], updateTabJoins, { flush: "post" })
watchEffect(() => {
  if (import.meta.server) return
  const style = document.documentElement.style
  if (toolbar.value) style.setProperty("--vitehub-page-bar", `${Math.max(0, viewportHeight.value - top.value)}px`)
  else style.removeProperty("--vitehub-page-bar")
})
const pillObservers = new Map<Element, MutationObserver>()
const markSide = ref<"start" | "end">()
function readMark() {
  const mark = document.querySelector<HTMLElement>(':root > :is(vitehub-pill, vitehub-tools-off)[edge="bottom"]')
  if (!mark) markSide.value = undefined
  else markSide.value = Number(mark.style.getPropertyValue("--at") || 100) < 50 ? "start" : "end"
}
function observePill(node: Element) {
  if (pillObservers.has(node)) return
  const childObserver = new MutationObserver(() => {
    readMark()
    update()
  })
  childObserver.observe(node, { attributes: true, attributeFilter: ["edge", "style"] })
  pillObservers.set(node, childObserver)
}
function disconnectPill(node: Element) {
  const childObserver = pillObservers.get(node)
  if (!childObserver) return
  childObserver.disconnect()
  pillObservers.delete(node)
}
function disconnectAllPills() {
  for (const childObserver of pillObservers.values()) childObserver.disconnect()
  pillObservers.clear()
}
onBeforeUnmount(() => {
  disconnectAllPills()
  document.documentElement.style.removeProperty("--vitehub-page-bar")
})
onMounted(() => {
  const html = document.documentElement
  const syncPills = () => {
    const current = new Set(html.querySelectorAll(":scope > :is(vitehub-pill, vitehub-tools-off)"))
    let changed = false
    for (const node of pillObservers.keys()) {
      if (!current.has(node)) {
        disconnectPill(node)
        changed = true
      }
    }
    for (const node of current) {
      if (!pillObservers.has(node)) {
        observePill(node)
        changed = true
      }
    }
    return changed
  }
  syncPills()
  readMark()
  useMutationObserver(
    html,
    () => {
      if (!syncPills()) return
      readMark()
      update()
    },
    { childList: true },
  )
})
function focusTrigger() {
  root.value?.querySelector<HTMLButtonElement>("[data-review-trigger]")?.focus({ preventScroll: true })
}
const handle = useTemplateRef<HTMLButtonElement>("handle")
const collapsed = computed(() => Boolean(props.folded) && !peek.value)
function focusTool(button?: HTMLElement | null) {
  if (collapsed.value) handle.value?.focus({ preventScroll: true })
  else button?.focus({ preventScroll: true })
}
const { height: barHeight } = useElementSize(bar, undefined, { box: "border-box" })
defineExpose({ focusTrigger, focusTool, top, toolbar, barHeight })
watch(
  () => props.folded,
  (folded) => !folded && (peek.value = false),
)
const { width: handleWidth, height: handleHeight } = useElementSize(handle, undefined, { box: "border-box" })
const foldTo = computed(() => ({
  "--handle-width": `${handleWidth.value || 40}px`,
  "--handle-height": `${handleHeight.value || 28}px`,
}))
async function showPill(event: MouseEvent) {
  peek.value = true
  if (event.detail !== 0) return
  await nextTick()
  toolbar.value?.querySelector<HTMLElement>("button:not(:disabled), a[href]")?.focus({ preventScroll: true })
}
const POPPER = "[data-reka-popper-content-wrapper]"
function pointerLeft(event: PointerEvent) {
  if (!peek.value || event.pointerType === "touch") return
  if (place.value?.contains(document.activeElement)) return
  if (!place.value?.querySelector('[aria-expanded="true"]')) peek.value = false
}
function focusLeft(event: FocusEvent) {
  if (!peek.value || event.target === handle.value) return
  const to = event.relatedTarget
  if (to instanceof Element && (place.value?.contains(to) || to.closest(POPPER))) return
  peek.value = false
}
onClickOutside(place, () => (peek.value = false), { ignore: [POPPER], detectIframe: true })
function keepFrameFocus(event: MouseEvent) {
  if (
    (document.activeElement instanceof HTMLIFrameElement ||
      (keyboard.value && props.editing && document.activeElement instanceof HTMLTextAreaElement)) &&
    event.target instanceof Element &&
    event.target.closest("button")
  )
    event.preventDefault()
}
watch(
  () => props.open,
  async (open) => {
    if (!open) return
    await nextTick()
    await props.settle?.()
    if (!props.open || props.keepFocus) return
    const target = panel.value?.querySelector<HTMLElement>("[data-comment-editor] textarea") ?? panel.value
    target?.focus({ preventScroll: true })
  },
)
</script>

<template>
  <Teleport to="body" :disabled="!overlay">
    <div
      v-bind="$attrs"
      ref="root"
      :data-comments-open="open || undefined"
      :data-keyboard="keyboard || undefined"
      :data-docked="docked || undefined"
      :data-phone-bar="phoneBar || undefined"
      :data-bare="bare || undefined"
      :data-mark="markSide"
      class="review-dock @container/review-dock pointer-events-none inset-x-2 bottom-(--review-dock-gap) flex max-h-[calc(100%-2rem)] flex-col items-center gap-2 sm:inset-x-4"
      :class="overlay ? 'fixed z-[60]' : 'absolute z-30'"
    >
      <Transition
        enter-active-class="motion-safe:transition-[opacity,translate,scale] motion-safe:duration-200 motion-safe:ease-(--ease-out)"
        enter-from-class="translate-y-2 scale-[0.98] opacity-0"
        leave-active-class="motion-safe:transition-[opacity,translate,scale] motion-safe:duration-150 motion-safe:ease-(--ease-out)"
        leave-to-class="translate-y-1 scale-[0.98] opacity-0"
      >
        <section
          v-show="open"
          id="drop-comments"
          ref="panel"
          :aria-label="label"
          tabindex="-1"
          class="pointer-events-auto relative flex h-[min(28rem,60dvh)] origin-bottom min-h-0 w-full max-w-md flex-col overflow-hidden rounded-[12px] bg-default shadow-md ring ring-default outline-none focus-visible:ring-2 focus-visible:ring-inverted"
          @keydown.esc.stop.prevent="emit('close')"
        >
          <div
            v-if="heading === 'row'"
            class="flex h-11 shrink-0 items-center gap-1 border-b border-default pr-1.5 pl-4"
          >
            <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ title }}</span>
            <UiButton
              aria-label="Collapse comments"
              icon="i-mingcute-down-line"
              size="sm"
              variant="ghost"
              @click="emit('close')"
            />
          </div>
          <div class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"><slot name="panel" /></div>
        </section>
      </Transition>
      <slot v-if="!docked" name="float" />
      <div
        ref="tabs"
        class="review-tabs pointer-events-none hidden w-full max-w-2xl shrink-0 flex-wrap-reverse justify-center gap-y-2 has-[>:not([data-state=none])]:flex [&>[data-decision]:not([data-collapsed])]:order-first"
      >
        <slot name="decision" />
      </div>
      <div
        ref="place"
        v-show="!docked || !bare"
        class="review-place relative z-[2] grid max-w-full shrink-0 justify-items-center"
        :class="{ 'review-away': hideTools }"
        :style="foldTo"
        :inert="hideTools"
        @focusout="focusLeft"
        @mousedown="keepFrameFocus"
        @pointerleave="pointerLeft"
      >
        <div
          ref="toolbar"
          role="group"
          aria-label="Document tools"
          class="review-toolbar pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 self-end rounded-[12px] border border-default surface-review p-1 [grid-area:1/1]"
          :class="{ folded: collapsed }"
          :inert="collapsed"
        >
          <slot name="toolbar" />
        </div>
        <UiTooltip
          v-if="$slots.handle"
          :disabled="!collapsed"
          text="Show tools"
          :kbds="['Z']"
          :content="{ side: 'top', sideOffset: 8 }"
        >
          <button
            ref="handle"
            :aria-label="handleLabel ?? 'Show tools'"
            class="review-handle pointer-events-auto self-end border border-default surface-review [grid-area:1/1]"
            :class="{ away: !collapsed }"
            :inert="!collapsed"
            type="button"
            @click="showPill"
          >
            <slot name="handle" />
          </button>
        </UiTooltip>
        <div
          v-if="$slots.below"
          v-show="!collapsed"
          class="review-below absolute inset-x-0 top-full flex h-(--review-dock-gap) items-center justify-center"
        >
          <slot name="below" />
        </div>
      </div>
      <slot v-if="docked" name="float" />
      <div
        v-if="docked || phoneBar"
        ref="bar"
        class="review-bar pointer-events-auto w-full border-t border-default bg-default px-2 pt-2"
        :class="!docked && 'sm:hidden'"
      >
        <slot name="bar" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.review-dock {
  --review-dock-gap: max(1rem, env(safe-area-inset-bottom));
  --review-comments-space: 0px;
}
.review-dock[data-comments-open] {
  --review-comments-space: calc(5rem + 0.5rem);
}

.review-dock[data-inbox] .review-toolbar {
  background-color: var(--ui-bg);
  backdrop-filter: none;
}

.review-dock[data-inbox]:where(:not([data-keyboard]):has(.review-toolbar:not(.folded)))::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset-inline: -0.5rem;
  bottom: calc(-1 * var(--review-dock-gap));
  height: calc(5rem + var(--review-dock-gap));
  background: linear-gradient(transparent, var(--ui-bg) 65%);
}

@media (width >= 40rem) {
  .review-dock[data-inbox]::before {
    inset-inline: -1rem;
  }
}

/* On a phone the bar is part of the screen's bottom edge, and the keyboard pushes it up. */
.review-dock[data-docked][data-docked] {
  --review-dock-gap: 0px;
  inset-inline: 0;
  bottom: var(--review-keyboard-inset, 0px);
}
.review-dock[data-docked]::before {
  content: none;
}
.review-dock[data-docked] > :not(.review-bar) {
  max-width: calc(100% - 1rem);
}
@media (width < 40rem) {
  .review-dock[data-phone-bar][data-phone-bar] {
    --review-dock-gap: 0px;
    inset-inline: 0;
    bottom: var(--review-keyboard-inset, 0px);
  }
  .review-dock[data-phone-bar]::before {
    content: none;
  }
  .review-dock[data-phone-bar] > :not(.review-bar) {
    max-width: calc(100% - 1rem);
  }
  .review-dock[data-phone-bar][data-bare] > .review-place {
    display: none;
  }
  .review-dock[data-phone-bar]
    > .review-tabs:not(:has(> :not([data-state="none"], [data-phone-screen]:not([data-full]), [data-page-tab]))) {
    display: none;
  }
}
.review-bar {
  padding-bottom: max(0.5rem, env(safe-area-inset-bottom));
}
.review-dock[data-keyboard] .review-bar {
  padding-bottom: 0.5rem;
}
/* ViteHub's mark is 44px wide, 2px from the screen's edge, and hides while the keyboard is up. */
.review-dock[data-mark="end"]:not([data-keyboard]) .review-bar {
  padding-inline-end: calc(3rem + env(safe-area-inset-right));
}
.review-dock[data-mark="start"]:not([data-keyboard]) .review-bar {
  padding-inline-start: calc(3rem + env(safe-area-inset-left));
}

.review-tabs {
  --toolbar-tuck: 8px;
  --review-card-height: max(0px, calc(var(--review-card-room, 100dvh) - 1rem - var(--review-comments-space)));
  /* The rows wrap upward, so flex-start is the bottom: every tab, short or tall, rests on the pill,
     or on the open card, which takes the first row so the other tabs stay in view above it. */
  align-items: flex-start;
}
.review-tabs:has(+ .review-place > .review-toolbar.folded) {
  --toolbar-tuck: 0px;
}
.review-tabs > :deep([data-toolbar-row]) {
  --tab-tuck: var(--toolbar-tuck);
}
.review-tabs > :deep([data-card-row]) {
  --tab-tuck: 8px;
}
.review-tabs > :deep(:is([data-toolbar-row], [data-card-row])) {
  --tab-overlap: calc(0.5rem + 1px + var(--tab-tuck));
}
/* Only tabs that touch share square corners. */
.review-tabs > :deep(:is([data-decision][data-collapsed], [data-items-tab])[data-joined-right]),
.review-tabs > :deep([data-page-tab][data-joined-right] .page-tab) {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}
.review-tabs > :deep(:is([data-decision][data-collapsed], [data-items-tab])[data-joined-left]),
.review-tabs > :deep([data-page-tab][data-joined-left] .page-tab) {
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
}
.review-tabs > :deep([data-decision][data-collapsed] + [data-page-tab] .page-tab),
.review-tabs
  > :deep(
    [data-decision][data-collapsed] + [data-page-tab]:is([data-state="none"], [data-state="open"]) + [data-items-tab]
  ),
.review-tabs > :deep([data-page-tab]:is([data-state="hint"], [data-state="count"]) + [data-items-tab]) {
  margin-left: -1px;
}

/* With the keyboard up the pill leaves the flow, so an open card rests on the keyboard instead of floating above
   the pill's empty space, and the screen left above the keyboard goes to the card. */
.review-away {
  position: absolute;
  bottom: 0;
  opacity: 0;
  visibility: hidden;
  transition:
    opacity 120ms var(--ease-out),
    visibility 0s 120ms;
}

.review-dock :deep([data-comment-trigger]) {
  --vh-bg-elevated: var(--ui-bg-elevated);
  --vh-primary: var(--ui-primary);
  --vh-inverted: var(--ui-text-inverted);
}

.review-toolbar {
  font:
    500 12px/1 ui-sans-serif,
    system-ui,
    sans-serif;
  /* Unfolding: the pill grows out of the handle and shows at once, as the + segment grows. */
  clip-path: inset(0 0 0 0 round 12px);
  transition:
    clip-path 250ms var(--ease-out),
    opacity 120ms var(--ease-out),
    visibility 0s;
}

/* Folding: it closes on the handle's box, and fades only once it's nearly there, so it reads as shrinking, not vanishing. */
.review-toolbar.folded {
  clip-path: inset(
    calc(100% - var(--handle-height)) calc(50% - var(--handle-width) / 2) 0 calc(50% - var(--handle-width) / 2) round
      10px
  );
  opacity: 0;
  visibility: hidden;
  transition:
    clip-path 250ms var(--ease-out),
    opacity 150ms var(--ease-out) 100ms,
    visibility 0s 250ms;
}

/* Zen's handle: Drop's mark, with a count of open comments and a dot for each person here, so neither goes unseen. */
.review-handle {
  position: relative;
  display: inline-flex;
  height: 28px;
  align-items: center;
  gap: 6px;
  border-radius: 10px;
  padding: 0 8px;
  color: var(--ui-text-toned);
  font:
    500 11px/1 ui-sans-serif,
    system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
  touch-action: manipulation;
  transition:
    opacity 150ms var(--ease-out) 100ms,
    scale 150ms var(--ease-out),
    color 150ms var(--ease-out),
    visibility 0s;
}

.review-handle.away {
  opacity: 0;
  visibility: hidden;
  transition:
    opacity 80ms var(--ease-out),
    visibility 0s 80ms;
}

@media (hover: hover) {
  .review-handle:hover {
    color: var(--ui-text);
  }
}

.review-handle:active {
  scale: 0.96;
}

.review-handle:focus-visible {
  outline: 1px solid rgb(255 255 255 / 45%);
  outline-offset: 1px;
}

/* A finger gets 44px to press, while the handle still looks small. */
@media (pointer: coarse) {
  .review-handle::before {
    position: absolute;
    inset: -9px -4px;
    content: "";
  }
}

:root:has(> :is(vitehub-pill, vitehub-tools-off)[edge="bottom"]) .review-place {
  max-width: calc(100% - 6rem);
}

/* A spacer separates a group from what came before it, so with nothing before it, it would only widen the pill's
   left padding. */
.review-toolbar > :deep(span[aria-hidden="true"]:empty:first-child) {
  display: none;
}

.review-toolbar :deep(button) {
  min-width: 28px;
  height: 28px;
  gap: 4px;
  border-radius: 8px;
  padding: 0 8px;
  background: transparent;
  /* Toned, not muted: muted at the disabled 75% opacity fell to 4.1:1 over light pages. */
  color: var(--ui-text-toned);
  font: inherit;
  touch-action: manipulation;
  transition-property: background-color, color, scale;
  transition-duration: 150ms;
  transition-timing-function: var(--ease-out);
}

.review-toolbar :deep([aria-label="Preview tools"] button),
.review-toolbar :deep([data-marker] button[data-icon]),
.review-toolbar :deep([data-move-tools] button[data-icon]),
.review-toolbar :deep(button[data-pill-icon]) {
  width: 28px;
  justify-content: center;
  padding: 0;
}

/* Gated so a tap on a touch screen doesn't leave the button lit. */
@media (hover: hover) {
  .review-toolbar :deep(button:where(:not(:disabled):hover)) {
    background: rgb(255 255 255 / 8%);
    color: var(--ui-text);
  }
}

.review-toolbar :deep(button:where(:not(:disabled):active)) {
  scale: 0.96;
}

.review-toolbar :deep(button[aria-pressed="true"]),
.review-toolbar :deep(button[aria-expanded="true"]),
.review-toolbar :deep(button[data-review-primary]) {
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}

.review-toolbar :deep(button[data-chosen]) {
  background: rgb(255 255 255 / 14%);
  color: var(--ui-text);
}

/* Closing the panel with Esc hands focus back to Comments. A solid white ring outside the button boxed it in against the
   pill's edge, so focus is the hover's fill with a grey hairline inside, still 4.5:1 against the pill. */
.review-toolbar :deep(button:focus-visible) {
  outline: 1px solid rgb(255 255 255 / 45%);
  outline-offset: -1px;
}

.review-toolbar :deep(button:focus-visible:not([aria-pressed="true"], [aria-expanded="true"], [data-review-primary])) {
  background: rgb(255 255 255 / 8%);
  color: var(--ui-text);
}

/* Keep the focus outline clear of the white fill. */
.review-toolbar
  :deep(
    button:focus-visible:not([data-chosen]):is([aria-pressed="true"], [aria-expanded="true"], [data-review-primary])
  ) {
  outline-offset: 1px;
}

.review-toolbar :deep(button > :is(.iconify, [data-slot="comment-icon"])) {
  width: 15px;
  height: 15px;
}

@media (prefers-reduced-motion: reduce) {
  .review-away,
  .review-toolbar,
  .review-toolbar.folded,
  .review-handle,
  .review-handle.away,
  .review-toolbar :deep(button) {
    transition: none;
  }
}

@media (pointer: coarse) {
  .review-dock:has(.review-below) {
    --review-dock-gap: max(1.5rem, env(safe-area-inset-bottom));
  }

  .review-toolbar :deep(button) {
    min-width: 44px;
    height: 44px;
  }

  /* After the gap above it, so the keyboard's edge wins over the room the folder's dots take. Safari keeps the layout
     viewport when its keyboard opens and only shrinks and pans the visual one, so the dock lifts by what the keyboard
     covers there; where the layout resizes, as on Android, the inset is 0. */
  .review-dock[data-keyboard] {
    --review-dock-gap: calc(0.5rem + var(--review-keyboard-inset, 0px));
  }
}

@media (width < 40rem) {
  .review-dock:has(:deep([data-review-canvas])) {
    inset-inline: 2px;
  }

  :root:has(> :is(vitehub-pill, vitehub-tools-off)[edge="bottom"])
    .review-dock:not([data-keyboard]):has(:deep([data-review-canvas])) {
    bottom: calc(3rem + var(--review-dock-gap));
  }

  :root:has(> :is(vitehub-pill, vitehub-tools-off)[edge="bottom"]) .review-place:has(:deep([data-review-canvas])) {
    max-width: 100%;
  }

  .review-toolbar:has(:deep([data-review-canvas])) {
    gap: 0;
    padding: 2px;
  }

  .review-toolbar :deep([data-review-canvas]) {
    gap: 0;
  }

  .review-toolbar :deep([data-review-zoom]) {
    justify-content: center;
    padding-inline: 2px;
  }

  .review-toolbar:has(:deep([data-review-canvas]))
    :deep([data-comment-trigger] :is([data-slot="label"], [data-slot="comment-count"]:not([data-unseen]))),
  .review-toolbar :deep([data-review-zoom] > .iconify) {
    display: none;
  }
}

/* When the ViteHub mark takes a strip of the dock, keep the prompt, comment count and pins on two rows. */
@media (width < 26rem) {
  :root:has(> :is(vitehub-pill, vitehub-tools-off)[edge="bottom"])
    .review-toolbar:has(:deep(:is([data-usage="copy-prompt"], [data-usage="agent"])))
    :deep([data-comment-trigger] [data-slot="label"]) {
    display: none;
  }
}

@media (width < 23rem) {
  .review-toolbar:has(:deep([aria-label="Hide comments"])) :deep([data-review-hand]) {
    display: none;
  }
}
</style>
