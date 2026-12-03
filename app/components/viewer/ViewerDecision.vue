<script setup lang="ts">
import type { DropDecision, DropPick } from "#shared/types"

const props = defineProps<{
  decisions: DropDecision[]
  picks: (DropPick | null)[]
  busy?: boolean
  readonly?: boolean
}>()
const emit = defineEmits<{ answer: [index: number, value: DecisionAnswer | null] }>()
const collapsed = defineModel<boolean>("collapsed", { default: false })
const shown = defineModel<number>("shown", { default: 0 })

const several = computed(() => props.decisions.length > 1)
const answeredCount = computed(() => props.picks.filter(Boolean).length)
const chosen = (index: number, option: number) =>
  props.picks[index]?.choices.some((choice) => choice.option === option) ?? false
const answerLabel = (index: number) => {
  const pick = props.picks[index]
  if (!pick) return ""
  return [...pick.choices.map((choice) => choice.title), ...(pick.text ? [`“${pick.text}”`] : [])].join(", ")
}
const tabLabel = computed(
  () => `${several.value ? "Questions" : "Question"}: ${answeredCount.value} of ${props.decisions.length} answered`,
)

const drafts = reactive(new Map<number, string>())
const draftOf = (index: number) => drafts.get(index) ?? props.picks[index]?.text ?? ""
function setDraft(index: number, text: string) {
  if (text === (props.picks[index]?.text ?? "")) drafts.delete(index)
  else drafts.set(index, text)
}
watch(
  () => [props.picks, props.busy] as const,
  ([picks, busy]) => {
    if (busy) return
    for (const [at, text] of drafts) if (text.trim() === (picks[at]?.text ?? "")) drafts.delete(at)
  },
)
const changed = (index: number) => draftOf(index).trim() !== (props.picks[index]?.text ?? "")
const ownOn = (index: number) => Boolean(props.picks[index]?.text) && !changed(index)

function choose(index: number, option: number) {
  if (props.busy || props.readonly) return
  emit("answer", index, toggleOption(props.decisions[index]!, props.picks[index] ?? null, option))
}
function write(index: number) {
  if (props.busy || props.readonly || !changed(index)) return
  emit("answer", index, writeAnswer(props.decisions[index]!, props.picks[index] ?? null, draftOf(index)))
}
function onKey(event: KeyboardEvent, index: number) {
  event.stopPropagation()
  if (event.key === "Escape") {
    event.preventDefault()
    setDraft(index, props.picks[index]?.text ?? "")
    if (event.target instanceof HTMLElement) event.target.blur()
  } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    write(index)
  }
}

const root = useTemplateRef<HTMLElement>("root")
const [DefineLabel, ReuseLabel] = createReusableTemplate<{ strong?: boolean; rider?: boolean }>()
const [DefineTab, ReuseTab] = createReusableTemplate()
const tab = ref(collapsed.value)
const morphing = ref<"fold" | "unfold" | null>(null)
const TAB_TUCKED_INTO_TOOLBAR = 8
let morphs: Animation[] = []
let morphRun = 0
watch(
  collapsed,
  (fold) => {
    if (morphs.length) {
      morphing.value = fold ? "fold" : "unfold"
      for (const animation of morphs) animation.reverse()
      return void settleMorph()
    }
    if (fold === tab.value) return
    if (reduced.value === "reduce" || !root.value) {
      tab.value = fold
      return
    }
    morphing.value = fold ? "fold" : "unfold"
    tab.value = false
    void nextTick(() => startMorph(fold))
  },
  { flush: "sync" },
)

function startMorph(fold: boolean) {
  const box = root.value
  const card = box?.querySelector<HTMLElement>(".card")
  const ghost = box?.querySelector<HTMLElement>(".ghost")
  const rider = box?.querySelector<HTMLElement>(".rider")
  const inCard = card?.querySelector<HTMLElement>(".label")
  const inTab = ghost?.querySelector<HTMLElement>(".label")
  const riderTitle = rider?.querySelector<HTMLElement>(".title")
  const tabTitle = inTab?.querySelector<HTMLElement>(".title")
  if (!box || !card || !ghost || !rider || !inCard || !inTab || !riderTitle || !tabTitle) return void settleMorph()
  const origin = box.getBoundingClientRect()
  const cardRect = inCard.getBoundingClientRect()
  const tabRect = inTab.getBoundingClientRect()
  const at = (rect: DOMRect, scale: number) => ({
    transform: `translate(${rect.left - origin.left}px, ${rect.top - origin.top}px) scale(${scale})`,
  })
  const riderInCard = at(cardRect, 1)
  const riderInTab = at(tabRect, tabRect.width / cardRect.width)
  const titleColor = { color: [getComputedStyle(riderTitle).color, getComputedStyle(tabTitle).color] }
  const side = (box.offsetWidth - ghost.offsetWidth) / 2
  const shut = {
    clipPath: `inset(${box.offsetHeight - ghost.offsetHeight}px ${side}px 0px round 8px 8px 0 0)`,
    translate: `0 ${TAB_TUCKED_INTO_TOOLBAR}px`,
  }
  const openKeepingRingAndShadow = { clipPath: "inset(-12px round 24px)", translate: "0 0" }
  const ease = "cubic-bezier(0.32, 0.72, 0, 1)"
  const ringAndShadowFade = { boxShadow: ["none", getComputedStyle(box).boxShadow] }
  morphs = fold
    ? [
        box.animate([openKeepingRingAndShadow, shut], { duration: 220, easing: ease, fill: "both" }),
        rider.animate([riderInCard, riderInTab], { duration: 220, easing: ease, fill: "both" }),
        riderTitle.animate(titleColor, { duration: 220, easing: ease, fill: "both" }),
        box.animate(ringAndShadowFade, { duration: 90, easing: "ease-out", fill: "both", direction: "reverse" }),
        card.animate({ opacity: [1, 0] }, { duration: 120, easing: "ease-out", fill: "both" }),
        ghost.animate({ opacity: [0, 1] }, { duration: 120, delay: 100, easing: "ease-out", fill: "both" }),
      ]
    : [
        box.animate([shut, openKeepingRingAndShadow], { duration: 280, easing: ease, fill: "both" }),
        rider.animate([riderInTab, riderInCard], { duration: 280, easing: ease, fill: "both" }),
        riderTitle.animate(titleColor, { duration: 280, easing: ease, fill: "both", direction: "reverse" }),
        box.animate(ringAndShadowFade, { duration: 140, delay: 140, easing: "ease-out", fill: "both" }),
        card.animate({ opacity: [0, 1] }, { duration: 200, delay: 80, easing: "ease-out", fill: "both" }),
        ghost.animate({ opacity: [1, 0] }, { duration: 120, easing: "ease-out", fill: "both" }),
      ]
  void settleMorph()
}

async function settleMorph() {
  const run = ++morphRun
  try {
    await Promise.all(morphs.map((animation) => animation.finished))
  } catch {
    return
  }
  if (run !== morphRun) return
  tab.value = morphing.value === "fold"
  morphing.value = null
  await nextTick()
  for (const animation of morphs) animation.cancel()
  morphs = []
}

const scroller = useTemplateRef<HTMLElement>("scroller")
const settled = ref(false)
let frames = 0
const settle = useRafFn(
  () => {
    if (++frames < 2) return
    settle.pause()
    settled.value = true
  },
  { immediate: false },
)
let opening = -1
watch(
  tab,
  () => {
    settled.value = false
    frames = 0
    settle.resume()
    if (opening < 0 && root.value?.contains(document.activeElement))
      void nextTick(() => root.value?.querySelector<HTMLElement>("button")?.focus())
    void nextTick(fades)
  },
  { immediate: import.meta.client },
)

const fadeTop = ref(false)
const fadeBottom = ref(false)
function fades() {
  const box = scroller.value
  if (!box) return
  fadeTop.value = box.scrollTop > 1
  fadeBottom.value = box.scrollTop + box.clientHeight < box.scrollHeight - 1
}
useResizeObserver(scroller, fades)

const reduced = usePreferredReducedMotion()
const DURATION = 280
const PEEK = 26
let glideFrom = 0
let glideTo = 0
let glideStart = 0
const gliding = useRafFn(
  ({ timestamp }) => {
    const box = scroller.value
    if (!box) return gliding.pause()
    const t = Math.min(1, Math.max(0, (timestamp - glideStart) / DURATION))
    box.scrollTop = glideFrom + (glideTo - glideFrom) * (1 - (1 - t) ** 3)
    fades()
    if (t === 1) gliding.pause()
  },
  { immediate: false },
)
function reveal(index: number, mode: "show" | "next") {
  const box = scroller.value
  const item = box?.querySelector<HTMLElement>(`[data-item="${index}"]`)
  if (!box || !item) return
  let top = item.offsetTop
  let grow = 0
  for (const panel of box.querySelectorAll<HTMLElement>(".panel")) {
    const delta = (panel.hasAttribute("data-open") ? panel.firstElementChild!.scrollHeight : 0) - panel.offsetHeight
    grow += delta
    if (panel.closest("[data-item]")!.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING) top += delta
  }
  const panel = item.querySelector<HTMLElement>(".panel")!
  const height =
    item.querySelector<HTMLElement>(".row")!.offsetHeight +
    (panel.hasAttribute("data-open") ? panel.firstElementChild!.scrollHeight : 0)
  const view = Math.min(box.scrollHeight + grow, Number.parseFloat(getComputedStyle(box).maxHeight))
  const max = box.scrollHeight + grow - view
  const start = box.scrollTop
  const want =
    mode === "next" || height > view - PEEK
      ? top - PEEK
      : Math.min(Math.max(start, top + height - view + PEEK), top - PEEK)
  glide(Math.max(0, Math.min(max, want)))
}

function glide(end: number) {
  const box = scroller.value
  if (!box) return
  const start = box.scrollTop
  gliding.pause()
  if (reduced.value === "reduce" || end === start) {
    box.scrollTop = end
    return fades()
  }
  glideFrom = start
  glideTo = end
  glideStart = performance.now()
  gliding.resume()
}

function open(index: number) {
  if (!props.decisions[index]) return
  opening = index
  collapsed.value = false
  shown.value = index
  void nextTick(() => {
    opening = -1
    reveal(index, "next")
    scroller.value?.querySelector<HTMLElement>(`[data-item="${index}"] .row`)?.focus({ preventScroll: true })
  })
}
defineExpose({ open })

let toggled = false
function toggleRow(index: number) {
  toggled = true
  shown.value = shown.value === index ? -1 : index
}
watch(shown, (index) => {
  const mode = toggled ? "show" : "next"
  toggled = false
  if (index >= 0) void nextTick(() => reveal(index, mode))
})
watch(
  () =>
    [
      shown.value,
      shown.value >= 0 && Boolean(props.decisions[shown.value]?.multiple && props.picks[shown.value]),
    ] as const,
  ([index, done], [was, wasDone]) => {
    if (done && !wasDone && index === was) void nextTick(() => revealDone(index))
  },
)
function revealDone(index: number) {
  const box = scroller.value
  const item = box?.querySelector<HTMLElement>(`[data-item="${index}"]`)
  const done = item?.querySelector<HTMLElement>(".own .done")
  if (!box || !item || !done) return
  const view = box.getBoundingClientRect()
  const below = done.getBoundingClientRect().bottom - (view.bottom - PEEK)
  const picked = item.querySelector<HTMLElement>('[aria-pressed="true"], .composer.on')
  const room = picked ? picked.getBoundingClientRect().top - (view.top + PEEK) : below
  const by = Math.min(below, room)
  if (by > 0) glide(Math.min(box.scrollTop + by, box.scrollHeight - box.clientHeight))
}

function nextOpen(from: number) {
  for (let step = 1; step <= props.decisions.length; step++) {
    const at = (from + step) % props.decisions.length
    if (!props.picks[at]) return at
  }
  return -1
}
</script>

<template>
  <section
    ref="root"
    :aria-label="several ? 'Questions' : 'Question'"
    class="decision pointer-events-auto relative flex w-full max-w-md flex-col overflow-hidden"
    :class="
      tab
        ? 'decision-tab shrink-0 border border-b-0 border-default bg-default'
        : 'rounded-[12px] bg-default shadow-md ring ring-default'
    "
    data-decision
    :data-collapsed="tab || undefined"
    :data-settled="settled || undefined"
  >
    <DefineLabel v-slot="{ strong, rider }">
      <span
        class="label inline-flex items-baseline gap-[0.36em] whitespace-nowrap"
        :class="morphing && !rider && 'invisible'"
      >
        <span class="title font-medium" :class="strong && 'text-highlighted'">{{
          several ? "Questions" : "Question"
        }}</span>
        <span class="tabular-nums">· {{ answeredCount }}/{{ decisions.length }}</span>
      </span>
    </DefineLabel>
    <DefineTab>
      <ReuseLabel />
      <UIcon class="size-3.5 shrink-0 rotate-180" name="i-mingcute-down-line" />
    </DefineTab>
    <button
      v-if="tab"
      aria-expanded="false"
      :aria-label="tabLabel"
      class="flex h-6 w-full min-w-0 shrink-0 items-center gap-1 px-2.5 text-left text-[11px] text-muted outline-none hover:text-toned focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
      type="button"
      @click="collapsed = false"
    >
      <ReuseTab />
    </button>
    <template v-else>
      <div class="card flex min-h-0 flex-col">
        <div class="flex min-h-[34px] shrink-0 items-center gap-2 pr-1.5 pl-3">
          <span class="min-w-0 flex-1 truncate text-[13px] text-muted">
            <ReuseLabel :strong="true" />
          </span>
          <UButton
            aria-expanded="true"
            aria-label="Fold"
            color="neutral"
            icon="i-mingcute-down-line"
            size="xs"
            variant="ghost"
            @click="collapsed = true"
          />
        </div>
        <div
          ref="scroller"
          class="scroller"
          :class="{ 'fade-top': fadeTop, 'fade-bottom': fadeBottom }"
          @scroll.passive="fades"
        >
          <ul class="rows">
            <li v-for="(decision, index) in decisions" :key="decision.id" :data-item="index">
              <button
                :aria-controls="`decision-${decision.id}`"
                :aria-expanded="shown === index"
                class="row"
                type="button"
                @click="toggleRow(index)"
              >
                <span class="state" :class="picks[index] && 'done'">
                  <svg v-if="picks[index]" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>
                </span>
                <span class="rq">
                  {{ decision.question
                  }}<span v-if="decision.multiple" class="font-normal text-muted"> · Multiple</span>
                </span>
                <span v-if="picks[index]" class="ra">{{ answerLabel(index) }}</span>
              </button>
              <div
                :id="`decision-${decision.id}`"
                class="panel"
                :data-open="shown === index || undefined"
                :inert="shown !== index"
              >
                <div class="panel-in">
                  <ol class="opts">
                    <li v-for="(option, at) in decision.options" :key="at">
                      <button
                        :aria-keyshortcuts="readonly || shown !== index ? undefined : String(at + 1)"
                        :aria-pressed="chosen(index, at)"
                        class="opt option"
                        :disabled="busy || readonly"
                        type="button"
                        @click="choose(index, at)"
                        @keydown.enter.space="$event.repeat && $event.preventDefault()"
                      >
                        <span class="mark" :class="!decision.multiple && 'round'">
                          <svg v-if="chosen(index, at)" aria-hidden="true" viewBox="0 0 24 24">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                          <template v-else>{{ at + 1 }}</template>
                        </span>
                        <span class="body">
                          <span class="t">{{ option.title }}</span>
                          <span v-if="option.recommended" class="rec">{{ option.recommended }}</span>
                          <span v-if="option.detail" class="d">{{ option.detail }}</span>
                        </span>
                      </button>
                    </li>
                    <li class="own">
                      <form class="composer" :class="ownOn(index) && 'on'" @submit.prevent="write(index)">
                        <span class="key" :class="!decision.multiple && 'round'">
                          <svg v-if="ownOn(index)" aria-hidden="true" viewBox="0 0 24 24">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                          <template v-else>{{ decision.options.length + 1 }}</template>
                        </span>
                        <textarea
                          aria-label="Your own answer"
                          :disabled="busy || readonly"
                          maxlength="500"
                          :placeholder="decision.note ?? 'Write your own answer'"
                          rows="1"
                          :value="draftOf(index)"
                          @input="setDraft(index, ($event.target as HTMLTextAreaElement).value)"
                          @keydown="onKey($event, index)"
                        />
                        <button
                          :aria-label="draftOf(index).trim() ? 'Save answer' : 'Remove answer'"
                          class="send"
                          :disabled="busy || readonly || !changed(index)"
                          type="submit"
                        >
                          <UIcon class="size-3.5" name="i-mingcute-arrow-up-line" />
                        </button>
                      </form>
                      <UButton
                        v-if="decision.multiple && picks[index]"
                        class="done"
                        color="neutral"
                        label="Done"
                        size="xs"
                        @click="shown = nextOpen(index)"
                      />
                    </li>
                  </ol>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </div>
      <div
        v-if="morphing"
        aria-hidden="true"
        class="ghost pointer-events-none absolute bottom-0 left-1/2 box-content flex h-6 -translate-x-1/2 items-center gap-1 rounded-t-[8px] border border-b-0 border-default bg-default px-2.5 text-[11px] whitespace-nowrap text-muted"
      >
        <ReuseTab />
      </div>
      <div
        v-if="morphing"
        aria-hidden="true"
        class="rider pointer-events-none absolute top-0 left-0 origin-top-left text-[13px] text-muted"
      >
        <ReuseLabel :rider="true" :strong="true" />
      </div>
    </template>
  </section>
</template>

<style scoped>
@property --fade-top {
  syntax: "<length>";
  inherits: false;
  initial-value: 0px;
}
@property --fade-bottom {
  syntax: "<length>";
  inherits: false;
  initial-value: 0px;
}

.decision {
  --ease: cubic-bezier(0.32, 0.72, 0, 1);
  --pressed: color-mix(in oklab, var(--ui-text-highlighted) 6%, transparent);
}

.decision-tab {
  width: fit-content;
  max-width: min(100%, 28rem);
  z-index: 1;
  margin-bottom: -0.5rem;
  border-radius: 8px 8px 0 0;
}

.scroller {
  position: relative;
  max-height: 224px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 var(--fade-top),
    #000 calc(100% - var(--fade-bottom)),
    transparent 100%
  );
  transition:
    --fade-top 160ms ease-out,
    --fade-bottom 160ms ease-out;
}
.scroller::-webkit-scrollbar {
  display: none;
}
.scroller.fade-top {
  --fade-top: 28px;
}
.scroller.fade-bottom {
  --fade-bottom: 28px;
}

.rows {
  padding: 0 4px 4px;
}
.row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  text-align: left;
  font-size: 12.5px;
  outline: none;
}
.row:hover {
  background: var(--ui-bg-elevated);
}
.row:focus-visible,
.opt:focus-visible {
  box-shadow: inset 0 0 0 2px var(--ui-border-inverted);
}
.state {
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px var(--ui-border-accented);
  color: var(--ui-bg);
  transition:
    background-color 180ms ease-out,
    box-shadow 180ms ease-out;
}
.state.done {
  background: var(--ui-bg-inverted);
  box-shadow: none;
}
.rq {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  color: var(--ui-text-highlighted);
}
.ra {
  max-width: 45%;
  overflow: hidden;
  font-size: 12px;
  color: var(--ui-text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
  transition:
    opacity 200ms ease-out 120ms,
    translate 200ms var(--ease) 120ms;
}
.row[aria-expanded="true"] .ra {
  opacity: 0;
  translate: 4px 0;
  transition-duration: 100ms;
  transition-delay: 0ms;
}

.panel {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 240ms var(--ease),
    opacity 120ms ease-in;
}
.panel[data-open] {
  grid-template-rows: 1fr;
  opacity: 1;
  transition:
    grid-template-rows 280ms var(--ease),
    opacity 200ms ease-out 60ms;
}
.panel-in {
  min-height: 0;
  overflow: hidden;
  translate: 0 -6px;
  transition: translate 240ms var(--ease);
}
.panel[data-open] .panel-in {
  translate: 0 0;
  transition-duration: 280ms;
}

.opts {
  display: flex;
  flex-direction: column;
  padding: 0 0 4px 22px;
}
.opt {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  min-height: 34px;
  padding: 7px 8px 7px 9px;
  border-radius: 9px;
  text-align: left;
  outline: none;
  transition:
    background-color 150ms ease-out,
    scale 150ms ease-out;
}
.opt:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
}
.opt[aria-pressed="true"] {
  background: var(--pressed);
}
.opt:active:not(:disabled) {
  scale: 0.99;
}
.opt:disabled {
  cursor: default;
}
.body {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 20px;
}
.t {
  font-weight: 500;
  color: var(--ui-text-highlighted);
}
/* A long detail wraps under the title instead of being cut off. */
.d {
  margin-left: 6px;
  font-size: 12px;
  color: var(--ui-text-muted);
}
.rec {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--ui-bg-elevated);
  font-size: 11px;
  line-height: 18px;
  color: var(--ui-text-toned);
  vertical-align: 1px;
}
.mark,
.key {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-muted);
  font: 600 10.5px/1 var(--font-mono);
  font-variant-numeric: tabular-nums;
  transition:
    background-color 150ms ease-out,
    color 150ms ease-out;
}
.mark.round,
.key.round {
  border-radius: 50%;
}
.opt[aria-pressed="true"] .mark,
.composer.on .key {
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}
svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.state svg {
  width: 10px;
  height: 10px;
}
svg {
  animation: pop 200ms var(--ease);
}
svg path {
  stroke-dasharray: 24;
  stroke-dashoffset: 0;
  animation: draw 220ms ease-out 40ms backwards;
}

.own {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
.composer {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  margin: 2px 0;
  padding-left: 8px;
  border: 1px solid var(--ui-border);
  border-radius: 9px;
  background: var(--ui-bg);
  transition: border-color 120ms ease-out;
}
.composer:hover,
.composer:focus-within {
  border-color: var(--ui-border-accented);
}
.composer.on {
  border-color: var(--ui-border-inverted);
}
.key {
  margin-top: 6px;
}
textarea {
  flex: 1;
  min-width: 0;
  max-height: 84px;
  padding: 6px 4px;
  border: 0;
  outline: 0;
  background: none;
  resize: none;
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-text-highlighted);
  field-sizing: content;
}
textarea::placeholder {
  color: var(--ui-text-dimmed);
}
.send {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  margin: 4px 4px 0 0;
  border-radius: 6px;
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}
.send:disabled {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-dimmed);
}
.done {
  flex: none;
  margin-top: 7px;
}

@keyframes pop {
  from {
    scale: 0.6;
    opacity: 0;
  }
}
@keyframes draw {
  from {
    stroke-dashoffset: 24;
  }
}

.decision:not([data-settled]) * {
  animation: none !important;
  transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .decision * {
    animation: none !important;
    transition: none !important;
  }
}
</style>
