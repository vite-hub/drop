<script setup lang="ts">
import { useDraft, type DraftRecord } from "vite-hub/sync/vue"
import { isPollPreview } from "comark-quiz/option"
import { tally } from "#shared/poll-results"
import { MAX_ANSWER_TEXT } from "#shared/schemas"
import type { DropDecision, DropPick, DropPickMessage, DropThreadResolution } from "#shared/types"
import type { PendingAttachment } from "vite-hub/ui"

const QuestionMarkdown = defineAsyncComponent(() =>
  import("~/components/viewer/question-markdown").then((module) => module.QuestionMarkdown),
)

const props = defineProps<{
  draftScope?: string
  decisions: DropDecision[]
  picks: (DropPick | null)[]
  threads?: DropPickMessage[][]
  resolutions?: (DropThreadResolution | undefined)[]
  manage?: boolean
  votes?: (DropPick[] | undefined)[]
  version?: number
  busy?: boolean
  readonly?: boolean
  fullScreenOnPhone?: boolean
  hidden?: boolean
}>()
const emit = defineEmits<{
  answer: [index: number, value: DecisionAnswer | null, onSaved?: (saved: boolean) => void, draft?: DraftRecord]
  edit: [index: number, id: string, body: string]
  resolve: [index: number, resolved: boolean]
}>()
const collapsed = defineModel<boolean>("collapsed", { default: false })
const shown = defineModel<number>("shown", { default: 0 })

const several = computed(() => props.decisions.length > 1)
const singlePoll = computed(() => !several.value && !props.decisions[0]!.decide)
const answeredCount = computed(() => props.picks.filter(Boolean).length)
const chosen = (index: number, option: number) =>
  props.picks[index]?.choices.some((choice) => choice.option === option) ?? false
const optionRows = computed(() =>
  props.decisions.map(({ options }) =>
    options.map((option) =>
      option.detail && isPollPreview(option.title, option.detail)
        ? { ...option, title: option.detail, detail: undefined }
        : option,
    ),
  ),
)
const choiceLabel = (index: number) =>
  props.picks[index]?.choices
    .map((choice) => optionRows.value[index]![choice.option]?.title ?? choice.title)
    .join(", ") ?? ""
const tabLabel = computed(() =>
  several.value
    ? `Questions: ${answeredCount.value} of ${props.decisions.length} answered`
    : `Question${answeredCount.value ? ", answered" : ""}`,
)

const results = computed(() =>
  props.decisions.map((decision, index) => {
    const votes = props.votes?.[index]
    const result = votes && !decision.decide ? tally(decision, votes, props.version ?? 0) : undefined
    return result?.total ? result : undefined
  }),
)
const share = (index: number, option: number) => {
  const result = results.value[index]
  return result?.total ? `${Math.round((result.voters[option]!.length / result.total) * 100)}%` : "0%"
}
const FACES = 3
const votersOf = (index: number, option: number) => results.value[index]?.voters[option] ?? []
const namesOf = (index: number, option: number) =>
  votersOf(index, option)
    .map((voter) => voter.name)
    .join(", ")
const answeredBy = (total: number) => (total === 1 ? "1 answer" : `${total} answers`)

const delivery = useInboxDelivery()
const drafts = props.decisions.map((question) =>
  useDraft(
    () => (props.draftScope ? delivery.account() : undefined),
    () => `${props.draftScope}:${question.id}`,
  ),
)
const draftOf = (index: number) => drafts[index]!.text.value
function setDraft(index: number, text: string) {
  drafts[index]!.text.value = text
}

const RECENT = 3
const now = useRelativeNow()
const mounted = useMounted()
const threadOf = (index: number) => props.threads?.[index] ?? []
const resolutionOf = (index: number) => props.resolutions?.[index]
const mayResolve = (index: number) =>
  !props.readonly &&
  (props.manage || threadOf(index).some((message) => message.mine && !message.id.startsWith("pending-")))
const unfolded = reactive(new Set<number>())
const shownThread = (index: number) => (unfolded.has(index) ? threadOf(index) : threadOf(index).slice(-RECENT))
const earlier = (index: number) => (unfolded.has(index) ? 0 : Math.max(0, threadOf(index).length - RECENT))
const editing = ref<{ index: number; id: string; body: string } | null>(null)
function startEdit(index: number, message: DropPickMessage) {
  if (props.busy) return
  editing.value = { index, id: message.id, body: message.body }
  void nextTick(() =>
    root.value?.querySelector<HTMLTextAreaElement>(`[data-message="${message.id}"] textarea`)?.focus(),
  )
}
function saveEdit() {
  if (props.busy) return
  const edit = editing.value
  editing.value = null
  const before = edit && threadOf(edit.index).find((message) => message.id === edit.id)
  if (!edit || !before || props.readonly || edit.body.trim() === before.body) return
  emit("edit", edit.index, edit.id, edit.body)
}
function onEditKey(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === "Escape") {
    event.preventDefault()
    editing.value = null
  } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    saveEdit()
  }
}

const added = props.decisions.map(() => useImagePicks())
const sending = reactive(new Map<number, PendingAttachment[]>())
const staged = (index: number) => added[index]!.picks.value.filter((pick) => !sending.get(index)?.includes(pick))
const sendAfterPaste = usePasteSend()
const dropped = reactive(new Map<number, string[]>())
const savedImages = (index: number) =>
  (props.picks[index]?.images ?? []).filter(
    (image) => !image.id.startsWith("pending-") && !dropped.get(index)?.includes(image.id),
  )
function dropImage(index: number, id: string) {
  dropped.set(index, [...(dropped.get(index) ?? []), id])
}

const changed = (index: number) =>
  Boolean(draftOf(index).trim()) || added[index]!.picks.value.length > 0 || Boolean(dropped.get(index)?.length)
const composing = computed(
  () => !collapsed.value && (Boolean(editing.value) || props.decisions.some((_, index) => changed(index))),
)
const hasOption = (index: number) => Boolean(props.picks[index]?.choices.length)
const ownOn = (index: number) =>
  !hasOption(index) && Boolean(props.picks[index]?.text || props.picks[index]?.images?.length) && !changed(index)
const keeps = (index: number) =>
  hasOption(index) ||
  Boolean(draftOf(index).trim() || props.picks[index]?.text) ||
  savedImages(index).length + added[index]!.picks.value.length > 0
const placeholder = (decision: DropDecision, index: number) =>
  threadOf(index).length ? "Reply" : (decision.note ?? (hasOption(index) ? "Add a comment" : "Write your own answer"))

function choose(index: number, option: number) {
  if (props.busy || props.readonly) return
  emit("answer", index, toggleOption(props.decisions[index]!, props.picks[index] ?? null, option))
}
async function write(index: number) {
  if (props.busy || props.readonly || !changed(index)) return
  const images = added[index]!
  const submitted = [...images.picks.value]
  const typed = draftOf(index)
  const said = typed.trim()
  const message = Boolean(said || submitted.length)
  const value = writeAnswer(
    props.picks[index] ?? null,
    message ? said : props.picks[index]?.text || "",
    savedImages(index).map((image) => image.id),
    submitted.map((pick) => pick.file),
  )
  const editor = drafts[index]!
  let draft: DraftRecord | undefined
  if (said && props.draftScope) {
    try {
      draft = await editor.snapshot()
    } catch (error) {
      editor.error.value = error
      return
    }
    if (draft.text !== typed || props.busy) return
  }
  if (said && !draft) setDraft(index, "")
  sending.set(index, submitted)
  const form = scroller.value?.querySelector<HTMLElement>(`[data-item="${index}"] form.composer`)
  const top = form?.getBoundingClientRect().top
  if (form && top !== undefined)
    void nextTick(() => {
      const box = scroller.value
      const by = form.getBoundingClientRect().top - top
      if (!box || by <= 0) return
      box.scrollTop += by
      fades()
    })
  emit(
    "answer",
    index,
    value && message ? { ...value, message: true } : value,
    (saved) => {
      sending.delete(index)
      if (!saved) {
        if (said && !draft && !draftOf(index)) setDraft(index, typed)
        return
      }
      if (draft) editor.clear(draft)
      for (const pick of submitted) images.remove(pick)
      if (!images.picks.value.length) images.clear()
      dropped.delete(index)
    },
    draft,
  )
}
function pasted(event: ClipboardEvent, index: number) {
  if (props.busy || props.readonly) return
  sendAfterPaste(event, { write: (text) => setDraft(index, text) }, () => write(index))
  added[index]!.paste(event)
}
function onKey(event: KeyboardEvent, index: number) {
  event.stopPropagation()
  if (event.key === "Escape") {
    event.preventDefault()
    setDraft(index, "")
    if (event.target instanceof HTMLElement) event.target.blur()
  } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    write(index)
  }
}

const root = useTemplateRef<HTMLElement>("root")
const [DefineLabel, ReuseLabel] = createReusableTemplate<{ strong?: boolean; rider?: boolean }>()
const [DefineTab, ReuseTab] = createReusableTemplate()
const [DefineDecision, ReuseDecision] = createReusableTemplate()
const tab = ref(collapsed.value)
const phone = useMediaQuery("(width < 40rem)")
const onPhone = computed(() => mounted.value && Boolean(props.fullScreenOnPhone) && phone.value)
const full = computed(() => onPhone.value && !tab.value)
const viewportStyle = ref<{ top: string; left: string; width: string; height: string }>()
let answerTrigger: HTMLElement | undefined
watch(full, (isOpen, _, cleanup) => {
  if (!isOpen) return
  if (!answerTrigger && document.activeElement instanceof HTMLElement) answerTrigger = document.activeElement
  const viewport = window.visualViewport
  if (!viewport) return
  const syncViewport = () => {
    viewportStyle.value = {
      top: `${viewport.offsetTop}px`,
      left: `${viewport.offsetLeft}px`,
      width: `${viewport.width}px`,
      height: `${viewport.height}px`,
    }
  }
  syncViewport()
  const stop = useEventListener(viewport, ["resize", "scroll"], syncViewport)
  cleanup(() => {
    stop()
    viewportStyle.value = undefined
  })
})
function answerFrom(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) answerTrigger = event.currentTarget
  collapsed.value = false
}
function returnToAnswer(event: Event) {
  event.preventDefault()
  const trigger = answerTrigger
  answerTrigger = undefined
  trigger?.focus({ preventScroll: true })
}
const morphing = ref<"fold" | "unfold" | null>(null)
const TAB_TUCKED_INTO_TOOLBAR = 8
let morphs: Animation[] = []
let morphRun = 0
watch(
  collapsed,
  (fold) => {
    if (fold) pendingFocus = undefined
    if (morphs.length) {
      morphing.value = fold ? "fold" : "unfold"
      for (const animation of morphs) animation.reverse()
      return void settleMorph()
    }
    if (morphing.value || fold === tab.value) return
    const box = root.value
    if (box?.contains(document.activeElement)) box.focus({ preventScroll: true })
    if (reduced.value === "reduce" || onPhone.value || !root.value) {
      tab.value = fold
      return void nextTick(focusAfterMorph)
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
  const frame = box?.querySelector<HTMLElement>(".frame")
  if (!box || !card || !ghost || !frame || fold !== collapsed.value) return void settleMorph()
  const origin = box.getBoundingClientRect()
  const tabBox = ghost.getBoundingClientRect()
  const cardBox = card.getBoundingClientRect()
  const clippedHeight = origin.height - tabBox.height
  const size = { height: `${origin.height}px`, flexShrink: "0" }
  const shut = {
    ...size,
    translate: `0 ${TAB_TUCKED_INTO_TOOLBAR}px`,
    marginTop: `${-clippedHeight - TAB_TUCKED_INTO_TOOLBAR}px`,
  }
  const expanded = { ...size, translate: "0 0", marginTop: "0px" }
  const outlineOfTab = {
    inset: `${tabBox.top - origin.top}px ${origin.right - tabBox.right}px ${origin.bottom - tabBox.bottom}px ${tabBox.left - origin.left}px`,
    borderRadius: "8px 8px 0 0",
    borderBottomColor: "transparent",
    boxShadow: "0 0 #0000, 0 0 #0000",
  }
  const outlineOfCard = {
    inset: "-1px",
    borderRadius: "13px",
    borderBottomColor: getComputedStyle(frame).borderTopColor,
    boxShadow: getComputedStyle(frame).boxShadow,
  }
  const contentInTab = {
    transform: `translate(${tabBox.left - cardBox.left}px, ${tabBox.top - cardBox.top}px)`,
    clipPath: `inset(0px ${cardBox.width - tabBox.width}px ${cardBox.height - tabBox.height}px 0px round 8px 8px 0 0)`,
  }
  const contentInCard = { transform: "translate(0px, 0px)", clipPath: "inset(0px 0px 0px 0px round 12px)" }
  const duration = fold ? 220 : 280
  const timing = { duration, fill: "both" } as const
  const motion = { ...timing, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
  const toward = (opened: Keyframe, folded: Keyframe) => (fold ? [opened, folded] : [folded, opened])
  const fade = (element: HTMLElement, from: Keyframe, to: Keyframe, start: number, end: number) =>
    element.animate(
      [
        { ...from, offset: 0 },
        { ...from, offset: start / duration, easing: "ease-out" },
        { ...to, offset: end / duration },
        { ...to, offset: 1 },
      ],
      timing,
    )
  morphs = []
  if (rider && riderTitle && inCard && inTab && tabTitle) {
    const cardRect = inCard.getBoundingClientRect()
    const tabRect = inTab.getBoundingClientRect()
    const at = (rect: DOMRect, scale: number) => ({
      transform: `translate(${rect.left - origin.left}px, ${rect.top - origin.top}px) scale(${scale})`,
    })
    const riderInCard = at(cardRect, 1)
    const riderInTab = at(tabRect, tabRect.width / cardRect.width)
    morphs.push(
      rider.animate(toward(riderInCard, riderInTab), motion),
      riderTitle.animate(
        toward({ color: getComputedStyle(riderTitle).color }, { color: getComputedStyle(tabTitle).color }),
        motion,
      ),
    )
  }
  morphs.push(
    box.animate(toward(expanded, shut), motion),
    frame.animate(toward(outlineOfCard, outlineOfTab), motion),
    card.animate(toward(contentInCard, contentInTab), motion),
    fold ? fade(card, { opacity: 1 }, { opacity: 0 }, 0, 100) : fade(card, { opacity: 0 }, { opacity: 1 }, 100, 280),
    fold ? fade(ghost, { opacity: 0 }, { opacity: 1 }, 100, 220) : fade(ghost, { opacity: 1 }, { opacity: 0 }, 0, 120),
  )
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
  const finished = morphs
  morphs = []
  tab.value = collapsed.value
  morphing.value = null
  await nextTick()
  for (const animation of finished) animation.cancel()
  focusAfterMorph()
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
const linkedReply = ref<string>()
let pendingFocus: { index: number; option?: number; reply?: string } | undefined
watch(
  tab,
  () => {
    settled.value = false
    frames = 0
    settle.resume()
    void nextTick(fades)
  },
  { immediate: import.meta.client },
)

const rows = useTemplateRef<HTMLElement>("rows")
const panelClips = useTemplateRef<HTMLElement[]>("panelClips")
const threadsList = useTemplateRef<HTMLElement[]>("threadsList")
const FADE = 28
const fadeTop = ref(false)
const fadeBottom = ref(false)
const overflows = ref(false)
const SIZES = ["Taller", "Tallest", "Shorter"] as const
const tall = ref(0)
function fades() {
  const box = scroller.value
  if (!box) return
  const bounds = box.getBoundingClientRect()
  const visibleComposers = [...box.querySelectorAll(".composer")].flatMap((field) => {
    const clip = field.closest(".panel-in")
    if (!clip?.parentElement) return []
    const fieldBounds = field.getBoundingClientRect()
    const clipBounds = clip.getBoundingClientRect()
    const top = Math.max(fieldBounds.top, clipBounds.top, bounds.top)
    const bottom = Math.min(fieldBounds.bottom, clipBounds.bottom, bounds.bottom)
    return bottom > top && getComputedStyle(clip.parentElement).opacity !== "0" ? [{ top, bottom }] : []
  })
  const over = (from: number, to: number) => visibleComposers.some(({ top, bottom }) => bottom > from && top < to)
  fadeTop.value = box.scrollTop > 1 && !over(bounds.top, bounds.top + FADE)
  fadeBottom.value =
    box.scrollTop + box.clientHeight < box.scrollHeight - 1 && !over(bounds.bottom - FADE, bounds.bottom)
  overflows.value = box.scrollHeight > box.clientHeight + 1
}
let atEnd = false
let lastTop = 0
const isAtEnd = (box: HTMLElement) => box.scrollTop + box.clientHeight >= box.scrollHeight - 1
const follows = () =>
  singlePoll.value && (Boolean(props.picks[0]) || changed(0) || threadOf(0).some((message) => message.mine))
watch(scroller, (box) => {
  if (!box) return
  atEnd = follows()
  lastTop = 0
})
function follow() {
  const box = scroller.value
  if (!box) return
  if (atEnd && follows()) box.scrollTop = box.scrollHeight
  atEnd = isAtEnd(box)
  lastTop = box.scrollTop
  fades()
}
function scrolled() {
  const box = scroller.value
  if (!box) return
  atEnd = isAtEnd(box) || (atEnd && box.scrollTop >= lastTop)
  lastTop = box.scrollTop
  fades()
}
watch(
  () => threadOf(0),
  () => {
    scrolled()
    void nextTick(follow)
  },
)
function resize() {
  tall.value = (tall.value + 1) % SIZES.length
  void nextTick(fades)
}
useResizeObserver(() => [scroller.value, rows.value, ...(panelClips.value ?? []), ...(threadsList.value ?? [])], follow)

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
    (item.querySelector<HTMLElement>(".row")?.offsetHeight ?? 0) +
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

function open(index: number, option?: number, reply?: string) {
  if (!props.decisions[index]) return
  linkedReply.value = reply
  if (reply && threadOf(index).some((message) => message.id === reply)) unfolded.add(index)
  pendingFocus = { index, option, reply }
  shown.value = index
  collapsed.value = false
  focusAfterMorph()
}
function focusAfterMorph() {
  if (morphing.value) return
  const target = pendingFocus
  if (target) {
    if (tab.value) return
    void nextTick(() => {
      if (pendingFocus !== target || collapsed.value || morphing.value || !scroller.value) return
      pendingFocus = undefined
      const { index, option } = target
      const item = scroller.value?.querySelector(`[data-item="${index}"]`)
      const reply = target.reply && item?.querySelector(`[data-message="${CSS.escape(target.reply)}"]`)
      if (reply) {
        gliding.pause()
        atEnd = false
        reply.scrollIntoView({ block: "center" })
      } else if (option !== undefined) {
        item?.querySelectorAll<HTMLButtonElement>(".panel[data-open] .option")[option]?.focus()
      } else {
        reveal(index, "next")
        item?.querySelector<HTMLElement>(":is(.row, .option)")?.focus({ preventScroll: true })
      }
    })
  } else {
    const box = root.value
    if (box && box === document.activeElement) box.querySelector("button")?.focus({ preventScroll: true })
  }
}
defineExpose({ open, composing, answerFrom, draftOf, setDraft })

let toggled = false
function toggleRow(index: number) {
  toggled = true
  shown.value = shown.value === index ? -1 : index
}
watch(shown, (index) => {
  const mode = toggled ? "show" : "next"
  toggled = false
  if (index >= 0 && !pendingFocus?.reply) void nextTick(() => reveal(index, mode))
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
  <DefineDecision>
    <section
      v-show="!hidden"
      ref="root"
      :aria-label="several ? 'Questions' : 'Question'"
      tabindex="-1"
      class="decision relative isolate flex w-full max-w-4xl flex-col outline-none"
      :class="
        tab
          ? 'decision-tab pointer-events-auto shrink-0 overflow-hidden border border-default bg-default'
          : morphing
            ? 'pointer-events-none min-h-0'
            : 'pointer-events-auto overflow-hidden rounded-[12px] bg-default shadow-md ring ring-default'
      "
      data-decision
      :data-collapsed="tab || undefined"
      :data-full="full || undefined"
      :style="full ? viewportStyle : undefined"
      :data-phone-screen="fullScreenOnPhone || undefined"
      :data-settled="settled || undefined"
    >
      <DefineLabel v-slot="{ strong, rider }">
        <span
          class="label inline-flex items-baseline gap-[0.36em] whitespace-nowrap"
          :class="several && morphing && !rider && 'invisible'"
        >
          <span class="title font-medium" :class="strong && 'text-highlighted'">{{
            several ? "Questions" : "Question"
          }}</span>
          <span v-if="several" class="tabular-nums">· {{ answeredCount }}/{{ decisions.length }}</span>
        </span>
      </DefineLabel>
      <DefineTab>
        <ReuseLabel />
        <Icon v-if="!several && answeredCount" class="size-3 shrink-0" name="i-mingcute-check-line" />
        <Icon class="size-3.5 shrink-0 rotate-180" name="i-mingcute-down-line" />
      </DefineTab>
      <button
        v-if="tab"
        aria-expanded="false"
        :aria-label="tabLabel"
        class="flex h-7 w-full min-w-0 shrink-0 items-center gap-1 px-2.5 text-left text-xs text-muted outline-none hover:text-toned focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
        type="button"
        @click="collapsed = false"
      >
        <ReuseTab />
      </button>
      <template v-else>
        <div
          v-if="morphing"
          aria-hidden="true"
          class="frame pointer-events-none absolute -z-1 rounded-[13px] border border-default bg-default shadow-md"
        />
        <div class="card flex min-h-0 flex-col" :inert="Boolean(morphing)">
          <div class="head items-center">
            <h2 v-if="several" class="min-w-0 flex-1 truncate text-[13px] text-muted">
              <ReuseLabel :strong="true" />
            </h2>
            <h2 v-else class="min-w-0 flex-1 py-[7px] text-[15px]/5 font-medium text-pretty text-highlighted">
              {{ decisions[0]!.question
              }}<span v-if="decisions[0]!.multiple" class="font-normal text-muted"> · Multiple</span>
            </h2>
            <p v-if="singlePoll" class="tally" role="status">
              <template v-if="results[0]">
                <span>{{ answeredBy(results[0].total) }}</span>
                <span v-if="results[0].ownWords">({{ results[0].ownWords }} written)</span>
              </template>
            </p>
            <UiButton
              v-if="(overflows || tall) && !full"
              :aria-label="SIZES[tall]"
              class="shrink-0 self-start"
              :icon="tall === SIZES.length - 1 ? 'i-mingcute-fullscreen-exit-line' : 'i-mingcute-fullscreen-line'"
              size="xs"
              :title="SIZES[tall]"
              variant="ghost"
              @click="resize"
            />
            <UiButton
              aria-expanded="true"
              :aria-label="full ? 'Close' : 'Fold'"
              class="shrink-0 self-start"
              :icon="full ? 'i-mingcute-close-line' : 'i-mingcute-down-line'"
              size="xs"
              variant="ghost"
              @click="collapsed = true"
            />
          </div>
          <div
            ref="scroller"
            class="scroller"
            :class="{ 'fade-top': fadeTop, 'fade-bottom': fadeBottom }"
            :data-size="tall || undefined"
            @scroll.passive="scrolled"
          >
            <ul ref="rows" class="rows">
              <li v-for="(decision, index) in decisions" :key="decision.id" :data-item="index">
                <button
                  v-if="several"
                  :aria-controls="`decision-${decision.id}`"
                  :aria-expanded="shown === index"
                  class="row"
                  type="button"
                  @click="toggleRow(index)"
                >
                  <span class="state" :class="picks[index] && 'done'" aria-hidden="true">
                    <svg v-if="picks[index]" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>
                    <template v-else>?</template>
                  </span>
                  <span class="rtext">
                    <span class="rq">
                      <span class="n">{{ index + 1 }}.</span> {{ decision.question
                      }}<span v-if="decision.multiple" class="font-normal text-muted"> · Multiple</span>
                    </span>
                    <span v-if="picks[index]" class="ra" :inert="shown === index || undefined">
                      <span class="ra-in">
                        <span v-if="choiceLabel(index)" class="ra-choice">{{ choiceLabel(index) }}</span>
                        <span v-if="picks[index]!.text" class="ra-text">“{{ picks[index]!.text }}”</span>
                        <span v-if="picks[index]!.images?.length" class="ra-images items-center">
                          <Icon class="size-3" name="i-mingcute-pic-line" />{{ picks[index]!.images!.length }}
                        </span>
                        <span v-if="results[index]" class="ra-count">{{ answeredBy(results[index]!.total) }}</span>
                      </span>
                    </span>
                  </span>
                </button>
                <div
                  :id="`decision-${decision.id}`"
                  class="panel"
                  :data-open="!several || shown === index || undefined"
                  :inert="several && shown !== index"
                  @transitionend="fades"
                >
                  <div ref="panelClips" class="panel-in">
                    <ol
                      class="opts"
                      :class="decision.columns ? 'cards' : undefined"
                      :style="decision.columns ? { '--columns': decision.columns } : undefined"
                    >
                      <li v-for="(option, at) in optionRows[index]" :key="at">
                        <button
                          :aria-keyshortcuts="readonly || (several && shown !== index) ? undefined : String(at + 1)"
                          :aria-pressed="chosen(index, at)"
                          class="opt option"
                          :data-results="results[index] ? '' : undefined"
                          :disabled="busy || readonly"
                          :style="results[index] ? { '--share': share(index, at) } : undefined"
                          type="button"
                          @click="choose(index, at)"
                          @keydown.enter.space="$event.repeat && $event.preventDefault()"
                        >
                          <img
                            v-if="decision.columns && option.image"
                            class="pic"
                            :alt="option.image.alt"
                            draggable="false"
                            loading="lazy"
                            :src="option.image.src"
                          />
                          <span class="mark" :class="!decision.multiple && 'round'">
                            <svg v-if="chosen(index, at)" aria-hidden="true" viewBox="0 0 24 24">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                            <template v-else>{{ at + 1 }}</template>
                          </span>
                          <span class="body">
                            <span class="t">
                              {{ option.title
                              }}<span v-if="option.recommended" class="rec">{{ option.recommended }}</span>
                            </span>
                            <span v-if="option.detail" class="d">{{ option.detail }}</span>
                          </span>
                          <span
                            v-if="votersOf(index, at).length"
                            class="faces"
                            role="img"
                            :aria-label="namesOf(index, at)"
                            :title="namesOf(index, at)"
                          >
                            <UiAvatar
                              v-for="(voter, place) in votersOf(index, at).slice(0, FACES)"
                              :key="place"
                              :alt="voter.name"
                              class="face"
                              size="3xs"
                              :src="voter.image"
                            />
                            <span v-if="votersOf(index, at).length > FACES" class="face more"
                              >+{{ votersOf(index, at).length - FACES }}</span
                            >
                          </span>
                          <span
                            v-if="results[index] && results[index]!.total > 1"
                            class="count"
                            :data-none="votersOf(index, at).length ? undefined : ''"
                            >{{ share(index, at) }}</span
                          >
                        </button>
                      </li>
                      <li class="own" :class="{ poll: singlePoll && !full }">
                        <p v-if="several && results[index]" class="tally">
                          {{ answeredBy(results[index]!.total)
                          }}<template v-if="results[index]!.ownWords">
                            · {{ results[index]!.ownWords }} in their own words</template
                          >
                        </p>
                        <div v-if="threadOf(index).length" class="messages">
                          <ol ref="threadsList" class="thread" :aria-label="`Messages on ${decision.question}`">
                            <li v-if="earlier(index)">
                              <button class="earlier" type="button" @click="unfolded.add(index)">
                                {{ earlier(index) }} earlier {{ earlier(index) === 1 ? "message" : "messages" }}
                              </button>
                            </li>
                            <li
                              v-for="message in shownThread(index)"
                              :key="message.id"
                              class="msg"
                              :class="message.mine ? 'mine' : message.agent && 'agent'"
                              :data-message="message.id"
                              :data-linked-reply="message.id === linkedReply || undefined"
                            >
                              <span class="who">
                                <img
                                  v-if="message.agent?.image"
                                  alt=""
                                  class="size-3 rounded-sm"
                                  :src="message.agent.image"
                                />
                                <span
                                  >{{ message.mine ? "You" : (message.agent?.name ?? message.by ?? "Someone") }}
                                  <template v-if="mounted"
                                    >·
                                    <time
                                      :datetime="new Date(message.at).toISOString()"
                                      :title="messageTimeTitle(message.at)"
                                      >{{ messageTime(message.at, now) }}</time
                                    ></template
                                  ><template v-if="message.onBehalfOf"> · for {{ message.onBehalfOf }}</template>
                                  <template v-if="message.agent?.model"> · {{ message.agent.model }}</template>
                                  <template v-if="message.editedAt"> · edited</template
                                  ><template v-if="message.agent?.via"> · via {{ message.agent.via }}</template></span
                                >
                                <AgentThreadLink :thread="message.agent?.thread" />
                              </span>
                              <textarea
                                v-if="editing?.id === message.id"
                                :value="editing!.body"
                                aria-label="Edit your message"
                                class="bubble edit"
                                :maxlength="MAX_ANSWER_TEXT"
                                rows="1"
                                @blur="saveEdit"
                                @input="editing!.body = ($event.target as HTMLTextAreaElement).value"
                                @keydown="onEditKey"
                              />
                              <div v-else class="bubble">
                                <QuestionMarkdown v-if="message.body" :body="message.body" />
                                <span v-if="message.images?.length" class="msg-images">
                                  <a
                                    v-for="image in message.images"
                                    :key="image.id"
                                    :href="image.url"
                                    rel="noopener"
                                    target="_blank"
                                    :title="image.filename"
                                  >
                                    <img :alt="image.filename" :src="image.url" />
                                  </a>
                                </span>
                                <button
                                  v-if="message.mine && !readonly && !message.id.startsWith('pending-')"
                                  :aria-label="message.body ? 'Edit your message' : 'Remove your image message'"
                                  class="pen"
                                  :disabled="busy"
                                  :title="message.body ? 'Edit' : 'Remove'"
                                  type="button"
                                  @click="
                                    message.body ? startEdit(index, message) : emit('edit', index, message.id, '')
                                  "
                                >
                                  <Icon
                                    class="size-3"
                                    :name="message.body ? 'i-mingcute-edit-2-line' : 'i-mingcute-close-line'"
                                  />
                                </button>
                              </div>
                            </li>
                          </ol>
                        </div>
                        <p v-if="threadOf(index).length && resolutionOf(index)" class="resolution">
                          <span class="who">
                            <Icon class="size-3" name="i-mingcute-check-line" />
                            <span
                              >Resolved<template v-if="resolutionOf(index)!.by">
                                by {{ resolutionOf(index)!.by }}</template
                              >
                              <template v-if="resolutionOf(index)!.onBehalfOf">
                                ({{ resolutionOf(index)!.onBehalfOf }})</template
                              >
                              <template v-if="resolutionOf(index)!.agent?.model">
                                · {{ resolutionOf(index)!.agent?.model }}</template
                              >
                              <AgentThreadLink :thread="resolutionOf(index)!.agent?.thread" />
                              <template v-if="mounted">
                                ·
                                <time
                                  :datetime="new Date(resolutionOf(index)!.at).toISOString()"
                                  :title="messageTimeTitle(resolutionOf(index)!.at)"
                                  >{{ messageTime(resolutionOf(index)!.at, now) }}</time
                                ></template
                              ></span
                            >
                          </span>
                        </p>
                        <form
                          class="composer"
                          :class="ownOn(index) && 'on'"
                          @dragover.prevent
                          @drop="!(busy || readonly) && added[index]!.drop($event)"
                          @submit.prevent="write(index)"
                        >
                          <div
                            v-if="savedImages(index).length || staged(index).length"
                            class="flex flex-wrap gap-1.5 px-1 pt-1.5"
                          >
                            <span v-for="image in savedImages(index)" :key="image.id" class="thumb">
                              <img :alt="image.filename" :src="image.url" />
                              <button
                                :aria-label="`Remove ${image.filename}`"
                                class="thumb-x"
                                :disabled="busy || readonly"
                                type="button"
                                @click="dropImage(index, image.id)"
                              >
                                <Icon class="size-2.5" name="i-mingcute-close-line" />
                              </button>
                            </span>
                            <span v-for="pick in staged(index)" :key="pick.id" class="thumb">
                              <img :alt="pick.file.name" :src="pick.previewUrl" />
                              <button
                                :aria-label="`Remove ${pick.file.name || 'image'}`"
                                class="thumb-x"
                                :disabled="busy || readonly"
                                type="button"
                                @click="added[index]!.remove(pick)"
                              >
                                <Icon class="size-2.5" name="i-mingcute-close-line" />
                              </button>
                            </span>
                          </div>
                          <p v-if="added[index]!.problem.value" class="px-1 pt-1 text-xs text-error" role="alert">
                            {{ added[index]!.problem.value }}
                          </p>
                          <div class="line">
                            <button
                              aria-label="Add an image, or paste one"
                              class="attach"
                              :disabled="busy || readonly"
                              title="Add an image, or paste one"
                              type="button"
                              @click="added[index]!.open()"
                            >
                              <Icon class="size-4" name="i-mingcute-add-line" />
                            </button>
                            <span v-if="drafts[index]?.error.value" role="alert" class="text-xs text-error"
                              >Couldn't save this draft. Copy it before leaving.</span
                            >
                            <textarea
                              :aria-label="hasOption(index) ? 'Comment on your answer' : 'Your own answer'"
                              :disabled="busy || readonly || (!!draftScope && !drafts[index]?.ready.value)"
                              :maxlength="MAX_ANSWER_TEXT"
                              :placeholder="placeholder(decision, index)"
                              rows="1"
                              :value="draftOf(index)"
                              @input="setDraft(index, ($event.target as HTMLTextAreaElement).value)"
                              @keydown="onKey($event, index)"
                              @paste="pasted($event, index)"
                            />
                            <button
                              :aria-label="keeps(index) ? 'Save answer' : 'Remove answer'"
                              class="send"
                              :disabled="busy || readonly || !changed(index)"
                              type="submit"
                            >
                              <Icon class="size-4" name="i-mingcute-arrow-up-line" />
                            </button>
                          </div>
                        </form>
                        <UiButton
                          v-if="threadOf(index).length && mayResolve(index)"
                          :aria-label="resolutionOf(index) ? 'Reopen thread' : 'Resolve thread'"
                          class="resolve"
                          :disabled="busy"
                          :icon="resolutionOf(index) ? 'i-mingcute-back-2-line' : 'i-mingcute-check-line'"
                          :label="resolutionOf(index) ? 'Reopen' : mounted && phone ? 'Resolve' : 'Resolve thread'"
                          size="xs"
                          variant="outline"
                          @click="emit('resolve', index, !resolutionOf(index))"
                        />
                        <UiButton
                          v-if="decision.multiple && picks[index] && several"
                          class="done"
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
          class="ghost pointer-events-none absolute bottom-0 left-1/2 box-content flex h-7 -translate-x-1/2 items-center gap-1 border border-b-0 border-transparent px-2.5 text-xs whitespace-nowrap text-muted"
        >
          <ReuseTab />
        </div>
        <div
          v-if="morphing && several"
          aria-hidden="true"
          class="rider pointer-events-none absolute top-0 left-0 origin-top-left text-[13px] text-muted"
        >
          <ReuseLabel :rider="true" :strong="true" />
        </div>
      </template>
    </section>
  </DefineDecision>
  <UiModal
    v-if="onPhone"
    :open="full && !hidden"
    :title="several ? 'Questions' : 'Question'"
    fullscreen
    :content="{ onOpenAutoFocus: focusAfterMorph, onCloseAutoFocus: returnToAnswer }"
    :ui="{ overlay: 'z-[70]', content: 'phone-question-modal z-[70]' }"
    @update:open="collapsed = !$event"
  >
    <template #content>
      <ReuseDecision />
    </template>
  </UiModal>
  <ReuseDecision v-else />
</template>

<style scoped>
.decision {
  --ease: cubic-bezier(0.32, 0.72, 0, 1);
  --pressed: color-mix(in oklab, var(--ui-text-highlighted) 6%, transparent);
}

.decision-tab {
  width: fit-content;
  max-width: min(100%, 42rem);
  z-index: 1;
  margin-bottom: calc(-1 * var(--tab-overlap, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border-radius: 8px;
}

.decision:not(.decision-tab, [data-full]) {
  z-index: 2;
  max-height: var(--review-card-height, none);
}

@media (width < 40rem) {
  .decision[data-phone-screen]:not([data-full]) {
    display: none;
  }
}

.decision[data-full] {
  position: fixed;
  inset: 0 auto auto 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  border: 0;
  color: inherit;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  border-radius: 0;
  box-shadow: none;
}

.decision[data-full] .card {
  flex: 1;
}

.decision[data-full] .head {
  min-height: 52px;
  align-items: center;
  border-bottom: 1px solid var(--ui-border);
}

.decision[data-full] .head h2 {
  font-size: 15px;
  line-height: 22px;
}

.decision[data-full] .scroller {
  flex: 1;
  max-height: none;
  padding-top: 8px;
}

.scroller {
  --fade-top: 0px;
  --fade-bottom: 0px;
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
}
.scroller:where(:has(.panel[data-open] :is(.opts:not(.cards) .d, .thread))) {
  max-height: clamp(224px, 38dvh, 360px);
}
.scroller[data-size="1"] {
  max-height: max(224px, 45dvh);
}
.scroller[data-size="2"] {
  max-height: max(224px, 75dvh);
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

.head {
  display: flex;
  min-height: 34px;
  flex: none;
  gap: 8px;
  padding: 0 6px 0 12px;
}
.head :deep(button) {
  margin-top: 3px;
}
.rows {
  padding: 0 4px 4px;
}
.row {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 8px 6px 7px;
  border-radius: 9px;
  text-align: left;
  font-size: 15px;
  line-height: 20px;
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
  width: 16px;
  height: 16px;
  margin-top: 2px;
  border-radius: 50%;
  background: light-dark(#fff0ac, #554114);
  color: light-dark(#814800, #ffda83);
  font: bold 12px/1 var(--font-sans);
  transition:
    background-color 180ms ease-out,
    box-shadow 180ms ease-out;
}
.state.done {
  background: light-dark(#087654, #66dfb0);
  color: var(--ui-bg);
  box-shadow: none;
}
.rtext {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.rq {
  font-weight: 500;
  color: var(--ui-text-highlighted);
}
.n {
  font-variant-numeric: tabular-nums;
}
/* The answer reads under its question, and folds away while the options show it. */
.ra {
  display: grid;
  line-height: 20px;
  grid-template-rows: 1fr;
  opacity: 1;
  transition:
    grid-template-rows 240ms var(--ease),
    opacity 200ms ease-out 80ms;
}
.row[aria-expanded="true"] .ra {
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 240ms var(--ease),
    opacity 100ms ease-in;
}
.ra-in {
  min-height: 0;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--ui-text-muted);
}
.ra-choice {
  color: var(--ui-text-toned);
}
.ra-choice + .ra-text::before {
  content: " · ";
}
.ra-images {
  display: inline-flex;
  gap: 2px;
  margin-left: 6px;
  vertical-align: -2px;
  font-variant-numeric: tabular-nums;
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
  padding: 0 0 4px;
}
.opt {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 6px 8px 6px 7px;
  border-radius: 9px;
  text-align: left;
  outline: none;
  transition:
    background-color 150ms ease-out,
    border-radius 150ms ease-out,
    scale 150ms ease-out;
}
.opt:hover:not(:disabled) {
  background: var(--ui-bg-elevated);
}
.opt[aria-pressed="true"] {
  background: var(--pressed);
}
/* Picked options next to each other join into one block, as selected rows do in a Finder list, instead of touching at
   their rounded corners. */
.opts:not(.cards) > li:has(+ li > .opt[aria-pressed="true"]) > .opt[aria-pressed="true"] {
  border-end-start-radius: 0;
  border-end-end-radius: 0;
}
.opts:not(.cards) > li:has(> .opt[aria-pressed="true"]) + li > .opt[aria-pressed="true"] {
  border-start-start-radius: 0;
  border-start-end-radius: 0;
}
/* Once you have answered, each option fills by its share of the answers, like a poll's bar. The fill is the only tint
   in the row, so its width reads as the share, and your own pick's fill is the darker one. */
.opt[data-results] {
  position: relative;
  isolation: isolate;
  overflow: hidden;
}
.opt[data-results][aria-pressed="true"]:not(:hover) {
  background: none;
}
.opt[data-results]::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  width: var(--share);
  background: color-mix(in oklab, var(--ui-text-highlighted) 9%, transparent);
  transition: width 240ms var(--ease);
}
.opt[data-results][aria-pressed="true"]::before {
  background: color-mix(in oklab, var(--ui-text-highlighted) 14%, transparent);
}
.count {
  flex: none;
  min-width: 36px;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  text-align: right;
  color: var(--ui-text-highlighted);
  font-variant-numeric: tabular-nums;
}
.count[data-none] {
  font-weight: 400;
  color: var(--ui-text-muted);
}
/* Who picked the option: overlapping faces, each ringed in the panel's background. */
.faces {
  display: flex;
  flex: none;
  align-items: center;
  height: 20px;
  padding-left: 4px;
}
.face {
  margin-left: -4px;
  box-shadow: 0 0 0 1.5px var(--ui-bg);
}
.face.more {
  display: grid;
  place-items: center;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  border-radius: 8px;
  background: var(--ui-bg-elevated);
  font-size: 9px;
  line-height: 1;
  font-weight: 500;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}
.tally {
  font-size: 12px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}
/* Keep the question's line breaks when the count and the expand button appear. */
.head h2:has(+ .tally) {
  flex: 0 0 calc(100% - clamp(10rem, 40%, 14rem));
}
.head .tally {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  justify-content: flex-end;
  column-gap: 0.3em;
  line-height: 15px;
}
.own .tally {
  flex-basis: 100%;
  padding: 2px 8px 0 31px;
  line-height: 18px;
}
.ra-count {
  color: var(--ui-text-dimmed);
}
.ra-in > * + .ra-count::before {
  content: " · ";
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
  overflow-wrap: anywhere;
  text-wrap: pretty;
  font-size: 15px;
  line-height: 20px;
}
.opts:not(.cards) .opt:has(.d) {
  padding-block: 10px;
}
.body:has(.d) .t {
  font-size: 15px;
  font-weight: 600;
}
.t {
  color: var(--ui-text-highlighted);
}
.d {
  display: block;
  margin-top: 4px;
  color: var(--ui-text-toned);
  font-size: 13px;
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
.mark {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  border-radius: 5px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-muted);
  font: 600 9.5px/1 var(--font-mono);
  font-variant-numeric: tabular-nums;
  transition:
    background-color 150ms ease-out,
    color 150ms ease-out;
}
.mark.round {
  border-radius: 50%;
}
.opt[aria-pressed="true"] .mark {
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}
/* A poll with columns shows its options as picture cards, the number or check on the picture's corner. */
.cards {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  gap: 4px;
}
.cards > .own {
  grid-column: 1 / -1;
}
.cards .opt {
  position: relative;
  flex-direction: column;
  height: 100%;
  padding: 4px 4px 6px;
}
.cards .opt[aria-pressed="true"] {
  box-shadow: inset 0 0 0 1.5px var(--ui-border-inverted);
}
.cards .mark {
  position: absolute;
  top: 9px;
  left: 9px;
  margin: 0;
  box-shadow: 0 0 0 1.5px var(--ui-bg);
}
.cards .opt:not(:has(.pic)) .mark {
  position: static;
  box-shadow: none;
}
.cards .body {
  width: 100%;
  padding: 0 4px;
}
.cards .faces {
  flex-wrap: wrap;
  row-gap: 2px;
  height: auto;
  min-height: 20px;
}
.pic {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 6px;
  background: var(--ui-bg-elevated);
  object-fit: cover;
}
@media (max-width: 40rem) {
  .cards {
    grid-template-columns: repeat(min(var(--columns), 2), minmax(0, 1fr));
  }
}
:is(.state, .mark) > svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  animation: pop 200ms var(--ease);
}
:is(.state, .mark) > svg path {
  stroke-dasharray: 24;
  stroke-dashoffset: 0;
  animation: draw 220ms ease-out 40ms backwards;
}

.own {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px;
}
/* The dock grows upward. Reserve one reply plus the single-line composer, including its border and margins, so a
   vote, a longer draft and a short reply leave the question where it is. A longer thread grows the card, and the
   card's one scroller takes over from there. */
.own.poll {
  --reply-room: 60px;
  min-height: calc(var(--reply-room) + 38px);
  align-content: flex-end;
  row-gap: 0;
}
.messages {
  display: contents;
}
.composer {
  flex: 1;
  min-width: 0;
  margin: 2px 0;
  border: 1px solid var(--ui-border);
  border-radius: 9px;
  background: var(--ui-bg);
  transition: border-color 120ms ease-out;
}
.composer:hover,
.composer.on {
  border-color: var(--ui-border-accented);
}
.composer:focus-within {
  border-color: var(--ui-text-muted);
}
.line {
  display: flex;
  align-items: flex-start;
  gap: 2px;
}
.attach {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  margin: 4px 0 0 2px;
  border-radius: 9999px;
  color: var(--ui-text-muted);
  outline: none;
  transition: color 120ms ease-out;
}
.attach:hover:not(:disabled) {
  color: var(--ui-text-toned);
}
.attach:focus-visible,
.send:focus-visible,
.thumb-x:focus-visible {
  box-shadow: 0 0 0 2px var(--ui-border-inverted);
}
.msg-images {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.msg-images:not(:first-child) {
  margin-top: 6px;
}
.msg-images img {
  display: block;
  max-width: 100%;
  max-height: 160px;
  border-radius: 6px;
  outline: 1px solid color-mix(in oklab, var(--ui-text-highlighted) 10%, transparent);
  outline-offset: -1px;
}
.thumb {
  position: relative;
  width: 44px;
  height: 44px;
  flex: none;
}
.thumb img {
  width: 100%;
  height: 100%;
  border-radius: 6px;
  object-fit: cover;
  outline: 1px solid color-mix(in oklab, var(--ui-text-highlighted) 10%, transparent);
  outline-offset: -1px;
}
.thumb-x {
  position: absolute;
  top: -5px;
  right: -5px;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
  outline: none;
}
.thumb-x::after {
  content: "";
  position: absolute;
  inset: -6px;
}
textarea {
  flex: 1;
  min-width: 0;
  max-height: 84px;
  padding: 6px 4px 6px 2px;
  border: 0;
  outline: 0;
  background: none;
  resize: none;
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-text-toned);
  field-sizing: content;
}
@media (pointer: coarse) {
  textarea {
    font-size: 16px;
  }
}
textarea::placeholder {
  color: var(--ui-text-dimmed);
  font-size: 13px;
}
.send {
  display: grid;
  flex: none;
  outline: none;
  place-items: center;
  width: 24px;
  height: 24px;
  margin: 4px 4px 0 0;
  border-radius: 9999px;
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}
@media (pointer: coarse) {
  .own.poll {
    min-height: calc(var(--reply-room) + 44px);
  }
  .attach,
  .send {
    position: relative;
    width: 32px;
    height: 32px;
    margin-top: 3px;
  }
  .attach {
    margin-left: 3px;
  }
  .attach {
    margin-right: -4px;
    margin-left: -2px;
  }
  .line > textarea {
    position: relative;
  }
  .send {
    margin-right: 3px;
  }
  .attach::after,
  .send::after {
    content: "";
    position: absolute;
    inset: -6px;
  }
  textarea {
    padding-block: 8px;
    line-height: 22px;
  }
}
.send:disabled {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-dimmed);
}
/* Scoped to the answer box: a bare .done also matched an answered row's circle. Both buttons sit beside the box, as
   tall as its single line: the 32px line plus the border, 40px with touch-sized buttons. */
.own :is(.done, .resolve) {
  flex: none;
  height: 34px;
  margin-top: 2px;
}
@media (pointer: coarse) {
  .own :is(.done, .resolve) {
    height: 40px;
  }
  .resolve {
    position: relative;
  }
  .resolve::after {
    content: "";
    position: absolute;
    inset: -8px;
  }
}
.thread {
  display: flex;
  flex-basis: 100%;
  flex-direction: column;
  gap: 6px;
  margin: 2px 0 6px;
}
.resolution {
  display: flex;
  flex-basis: 100%;
  align-items: center;
  justify-content: flex-end;
  min-height: 20px;
  margin: -4px 0 2px;
}
.earlier {
  padding: 2px 4px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--ui-text-muted);
  outline: none;
}
.earlier:hover {
  color: var(--ui-text-toned);
}
.earlier:focus-visible,
.pen:focus-visible {
  box-shadow: 0 0 0 2px var(--ui-border-inverted);
}
.msg {
  display: flex;
  max-width: 85%;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.msg.mine {
  align-self: flex-end;
  align-items: flex-end;
}
/* Your message comes in as you send it, from the box below it. The saved copy that replaces it doesn't play it again. */
.msg[data-message^="pending-"] {
  transform-origin: bottom right;
  animation: sent 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.who {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  font-size: 11px;
  color: var(--ui-text-dimmed);
}
.bubble {
  position: relative;
  padding: 5px 10px;
  border-radius: 12px;
  background: var(--ui-bg-elevated);
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-text-highlighted);
  overflow-wrap: anywhere;
}
.reply-markdown :deep(* + :is(p, pre, blockquote, ul, ol, h1, h2, h3, h4, h5, h6, hr, table)) {
  margin-block-start: 0.5em;
}
.reply-markdown :deep(a) {
  text-decoration: underline;
}
.reply-markdown :deep(ul) {
  list-style: disc;
  padding-inline-start: 1.5em;
}
.reply-markdown :deep(ol) {
  list-style: decimal;
  padding-inline-start: 1.5em;
}
.reply-markdown :deep(blockquote) {
  border-inline-start: 2px solid currentColor;
  padding-inline-start: 0.5em;
}
.reply-markdown :deep(pre) {
  white-space: pre-wrap;
}
.reply-markdown :deep(:is(h1, h2, h3, h4, h5, h6)) {
  font-weight: 600;
}
.msg[data-linked-reply] .bubble {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}
.msg.mine .bubble {
  border-bottom-right-radius: 4px;
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}
.msg:not(.mine) .bubble {
  border-bottom-left-radius: 4px;
}
.msg .bubble.edit {
  min-width: 12rem;
  max-height: 120px;
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
  outline: 2px solid var(--ui-border-inverted);
}
.pen {
  position: absolute;
  top: 50%;
  right: calc(100% + 4px);
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  translate: 0 -50%;
  border-radius: 6px;
  color: var(--ui-text-dimmed);
  opacity: 0;
  outline: none;
  transition: opacity 120ms ease-out;
}
.msg:hover .pen,
.pen:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .pen {
    opacity: 1;
  }
}

@keyframes pop {
  from {
    scale: 0.6;
    opacity: 0;
  }
}
@keyframes sent {
  from {
    opacity: 0;
    transform: translateY(4px) scale(0.97);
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
