import { promiseTimeout } from "@vueuse/core"
import type { FrameMessage } from "#shared/frame-messages"
import { MAX_COMMENT_LABEL, type CommentInput } from "#shared/schemas"
import type { DropComment, DropDetail } from "#shared/types"
import type { UiControl } from "#shared/ui-usage"
import type { FrameBox } from "~/composables/useDropFrame"
import type { Sent } from "./useDrop"

type PendingComment = Omit<CommentInput, "body" | "mentions">
type Area = { ox: number; oy: number; ow: number; oh: number }
type Rect = { left: number; top: number; right: number; bottom: number }
export type CommentedText = {
  quote: string
  quoteContext?: CommentInput["quoteContext"]
  selector: string
  label: string
  rect: Rect
}
type Lightbox = {
  src: string
  alt: string
  imageKey?: string
  selector: string
  label: string
  from?: { left: number; top: number; width: number; height: number }
  at?: number
  pdfPage?: number
  file?: File
}
export type ViewerPopover = { x: number; y: number } & (
  | {
      type: "new"
      pending: PendingComment
      body?: string
      error?: string
      shot?: number
      frameShot?: boolean
      start?: boolean
    }
  | { type: "thread"; id: string; requestId?: string; keepFocus?: boolean }
)
export type ViewerTool = "browse" | "comment" | "measure" | "mark" | "move"
export type ViewerOverlays = { rulers: boolean; xray: boolean; pins: boolean }
export const SHOT_WAIT = 10_000
const SHOTS_KEPT = 8

interface Capture {
  file: Promise<File | null>
  settle: (file: File | null) => void
  settled: boolean
  claimed: boolean
  frameShot?: number
}

type PointerMessage = Extract<
  FrameMessage,
  {
    type:
      | "selection"
      | "image"
      | "area"
      | "area-shot"
      | "marker"
      | "key"
      | "marks"
      | "mark-retry"
      | "moves"
      | "move-over"
      | "drawing"
      | "draft-place"
      | "page-click"
  }
>

export function useViewerAnnotations(options: {
  drop: Ref<DropDetail>
  comments?: Ref<readonly DropComment[]>
  editing: Ref<boolean>
  enabled?: Ref<boolean>
  canvas?: Readonly<Ref<boolean>>
  reviewOpen?: Ref<boolean>
  shot?: (file: File | null) => void
  onPageClick?: () => void
  onMoveOver?: () => void
  onShortcut?: (key: string, action: () => boolean | undefined, control?: UiControl) => void
}) {
  const { drop, editing } = options
  const selection = ref<CommentedText | null>(null)
  const hasSelection = ref(false)
  let pressingSelection = false
  let deferredSelectionClear = false
  let stopSelectionPress: (() => void) | undefined
  const releaseSelection = useTimeoutFn(
    () => {
      const shouldClear = deferredSelectionClear
      endSelectionPress()
      if (shouldClear) clearSelection()
    },
    300,
    { immediate: false },
  )
  function endSelectionPress() {
    stopSelectionPress?.()
    stopSelectionPress = undefined
    releaseSelection.stop()
    pressingSelection = false
    deferredSelectionClear = false
  }
  function pressSelectionBar() {
    endSelectionPress()
    pressingSelection = true
    if (typeof window === "undefined") return
    stopSelectionPress = useEventListener(
      window,
      ["pointerup", "pointercancel"],
      () => {
        stopSelectionPress?.()
        stopSelectionPress = undefined
        releaseSelection.start()
      },
      { capture: true, once: true },
    )
  }
  watch(selection, (value) => !value && endSelectionPress(), { flush: "sync" })
  onScopeDispose(endSelectionPress)
  function clearSelection() {
    endSelectionPress()
    hasSelection.value = false
    selection.value = null
  }
  const lightbox = ref<Lightbox | null>(null)
  const popover = ref<ViewerPopover | null>(null)
  const draftPlace = ref<{ rail: boolean; pin?: boolean; rect: Rect } | null>(null)
  const threadPlace = ref<{ id: string; rail: boolean; rect: Rect } | null>(null)
  watch(
    () => (popover.value?.type === "thread" ? popover.value.id : null),
    (id) => threadPlace.value?.id !== id && (threadPlace.value = null),
  )
  watch(
    () => popover.value?.type === "new" && ["text", "area"].includes(popover.value.pending.kind),
    (placed) => !placed && (draftPlace.value = null),
  )
  let awaited: string | null = null
  let focusGeneration = 0
  const beginFocus = () => {
    awaited = null
    return ++focusGeneration
  }
  const isFocusCurrent = (generation: number) => generation === focusGeneration
  let lastShot = 0
  const captures = new Map<number, Capture>()
  const framed = new Map<number, number>()
  const cancelShot = createEventHook<number>()
  function capture(taken?: File, frameShot?: number) {
    const id = ++lastShot
    const { promise, resolve } = Promise.withResolvers<File | null>()
    const entry: Capture = {
      file: promise,
      settled: false,
      claimed: false,
      frameShot,
      settle: (file) => {
        entry.settled = true
        resolve(file)
      },
    }
    captures.set(id, entry)
    for (const old of [...captures.keys()].slice(0, -SHOTS_KEPT)) forget(old)
    if (taken) entry.settle(taken)
    return id
  }
  function forget(id: number, cancel = true) {
    const entry = captures.get(id)
    if (cancel && entry && !entry.settled && !entry.claimed && entry.frameShot !== undefined)
      void cancelShot.trigger(entry.frameShot)
    entry?.settle(null)
    captures.delete(id)
    for (const [n, shot] of framed) if (shot === id) framed.delete(n)
  }
  function shotFor(id: number | undefined, cap = SHOT_WAIT): Promise<File | null> {
    const entry = id === undefined ? undefined : captures.get(id)
    if (!entry) return Promise.resolve(null)
    entry.claimed = true
    if (entry.settled) return entry.file
    return Promise.race([entry.file, promiseTimeout(cap).then(() => null)])
  }
  watch(
    () => (popover.value?.type === "new" ? popover.value.shot : undefined),
    (_next, previous) => {
      if (previous === undefined) return
      const entry = captures.get(previous)
      if (entry && !entry.settled && !entry.claimed) forget(previous)
    },
    { flush: "sync" },
  )
  let shotTaken = false
  function dropShot() {
    if (shotTaken) options.shot?.(null)
    shotTaken = false
  }
  const awaitThread = (id: string | null, generation?: number) => {
    if (generation !== undefined && generation !== focusGeneration) return false
    awaited = id
    return true
  }
  const commenting = computed(() => drop.value.canComment && !editing.value && (options.enabled?.value ?? true))

  const tool = ref<ViewerTool>("browse")
  const overlays = reactive<ViewerOverlays>({ rulers: false, xray: false, pins: true })
  const areaMode = computed(() => tool.value === "comment")
  const canDrawArea = computed(
    () => commenting.value && !lightbox.value && ["markdown", "image", "html", "app"].includes(drop.value.kind),
  )
  const frameTool = computed<ViewerTool>(() =>
    canDrawArea.value && options.reviewOpen?.value && tool.value === "browse" && popover.value?.type !== "thread"
      ? "comment"
      : tool.value,
  )
  const drawing = ref(false)
  watch(frameTool, () => (drawing.value = false))
  function setTool(next: ViewerTool) {
    if (!(options.enabled?.value ?? true) && next !== "browse") return
    if ((next === "comment" || next === "mark") && !canDrawArea.value) return
    if (next === "measure" && !inspectsPage.value) return
    if (next === "move" && !canMove.value) return
    if (tool.value === "move" && next === "comment" && designUnsent.value) {
      moveCommentRequests.value++
      return true
    }
    if (options.reviewOpen && next !== "comment") options.reviewOpen.value = false
    awaited = null
    focusGeneration++
    popover.value = selection.value = null
    tool.value = tool.value === next ? "browse" : next
    return true
  }
  const toggleArea = () => setTool("comment")
  function toggleOverlay(name: keyof ViewerOverlays) {
    if (!(options.enabled?.value ?? true)) return
    if (name === "xray" && !inspectsPage.value) return
    overlays[name] = !overlays[name]
    return true
  }
  const inspectsPage = computed(() => !options.canvas?.value && ["html", "app"].includes(drop.value.kind))
  watch(
    inspectsPage,
    (available) => {
      if (available) return
      if (tool.value === "measure") tool.value = "browse"
      overlays.xray = false
    },
    { flush: "sync" },
  )
  watch(canDrawArea, (value) => !value && ["comment", "mark"].includes(tool.value) && (tool.value = "browse"))
  const canMove = computed(() => canDrawArea.value && inspectsPage.value)
  watch(canMove, (value) => !value && tool.value === "move" && (tool.value = "browse"), { flush: "sync" })
  watch(
    () => popover.value?.type === "new",
    (writing) => !writing && dropShot(),
  )

  const pen = reactive<MarkPen>({ tip: "marker", color: "pink", sizes: { marker: 1, pen: 1, arrow: 1, text: 1 } })
  const penStyle = computed(() => ({
    tool: pen.tip,
    color: MARK_COLORS[pen.color],
    width: MARK_TIPS[pen.tip].sizes[pen.sizes[pen.tip]]!,
  }))
  const marks = ref(0)
  const finishing = ref(false)
  const moveCommentRequests = ref(0)
  const moves = reactive({ undo: false, redo: false, rev: 0, sent: -1 })
  const designUnsent = computed(() => moves.undo && moves.rev !== moves.sent)
  let moveGeneration = 0
  function forgetMoves() {
    moveGeneration++
    Object.assign(moves, { undo: false, redo: false, rev: 0, sent: -1 })
  }
  async function sendMoves<T extends Pick<DropComment, "delivery">>(sending: Promise<Sent<T>>) {
    const generation = moveGeneration
    const { rev } = moves
    const result = await sending
    if ("value" in result && result.value.delivery?.status !== "failed" && generation === moveGeneration) {
      moves.sent = Math.max(moves.sent, rev)
    }
    return result
  }
  watch(tool, () => (finishing.value = false))
  function mark(tip: MarkTip = pen.tip) {
    pen.tip = tip
    return tool.value === "mark" || setTool("mark")
  }
  const move = () => tool.value === "move" || setTool("move")
  function resize(step: number) {
    const sizes = MARK_TIPS[pen.tip].sizes
    pen.sizes[pen.tip] = Math.min(sizes.length - 1, Math.max(0, pen.sizes[pen.tip] + step))
  }
  const draftingArea = computed(
    () => popover.value?.type === "new" && ["area", "image"].includes(popover.value.pending.kind),
  )

  function dismiss() {
    const waiting = awaited !== null
    awaited = null
    focusGeneration++
    if (waiting || popover.value || selection.value) popover.value = selection.value = null
    else tool.value = "browse"
  }

  function receive(message: PointerMessage, frame: FrameBox) {
    const x = (value: number) => frame.left + value * frame.scale
    const y = (value: number) => frame.top + value * frame.scale
    if (message.type === "marker" && message.focused && message.id !== awaited) return
    if (message.type === "marker" || message.type === "area" || message.type === "image") {
      awaited = null
      focusGeneration++
    }
    if (message.type === "selection") {
      if (message.clear && pressingSelection) {
        deferredSelectionClear = true
      } else {
        if (!message.clear) deferredSelectionClear = false
        hasSelection.value = !message.clear
        selection.value =
          message.clear || !commenting.value
            ? null
            : {
                quote: message.quote,
                quoteContext: message.quoteContext,
                selector: message.selector,
                label: message.label,
                rect: {
                  left: x(message.rect.left),
                  top: y(message.rect.top),
                  right: x(message.rect.right),
                  bottom: y(message.rect.bottom),
                },
              }
      }
    }
    if (message.type === "image") {
      const from = message.rect && {
        left: x(message.rect.left),
        top: y(message.rect.top),
        width: (message.rect.right - message.rect.left) * frame.scale,
        height: (message.rect.bottom - message.rect.top) * frame.scale,
      }
      lightbox.value = {
        src: message.src,
        alt: message.alt,
        imageKey: message.imageKey,
        selector: message.selector,
        label: message.label,
        from,
      }
    }
    if (message.type === "marks") marks.value = message.count
    if (message.type === "mark-retry") finishing.value = false
    if (message.type === "moves") Object.assign(moves, { undo: message.undo, redo: message.redo, rev: message.rev })
    if (message.type === "move-over") {
      finishing.value = false
      options.onMoveOver?.()
    }
    if (message.type === "page-click") options.onPageClick?.()
    if (message.type === "drawing") drawing.value = message.on
    if (message.type === "draft-place" && !editing.value) {
      const rect = {
        left: x(message.rect.left),
        top: y(message.rect.top),
        right: x(message.rect.right),
        bottom: y(message.rect.bottom),
      }
      if (message.id) {
        if (popover.value?.type === "thread" && popover.value.id === message.id)
          threadPlace.value = { id: message.id, rail: message.rail, rect }
      } else if (popover.value?.type === "new") draftPlace.value = { rail: message.rail, pin: message.pin, rect }
    }
    if (message.type === "area") {
      drawing.value = false
      dropShot()
      let shot: number | undefined
      if (commenting.value && message.shot !== undefined) {
        const before = framed.get(message.shot)
        if (before !== undefined) forget(before, false)
        shot = capture(undefined, message.shot)
        framed.set(message.shot, shot)
      }
      const marked = tool.value === "mark"
      const moved = tool.value === "move"
      if (marked || moved) tool.value = "browse"
      if (commenting.value) {
        const { kind = "area", areaLayout, imageKey, selector, label, ox, oy, ow, oh, quote, ink, changes } = message
        draftPlace.value = null
        popover.value = {
          type: "new",
          pending: {
            kind,
            areaLayout,
            imageKey,
            selector,
            label,
            ox,
            oy,
            ow,
            oh,
            ...(marked && quote ? { quote } : {}),
            ...(marked && ink ? { ink } : {}),
            ...(moved && changes ? { changes } : {}),
          },
          x: x(message.rect.left),
          y: y(message.rect.bottom),
          ...(shot === undefined ? {} : { shot, frameShot: true }),
          ...(message.start || (kind === "image" && shot === undefined) ? { start: true } : {}),
        }
      }
    }
    const shot = message.type === "area-shot" ? framed.get(message.shot) : undefined
    if (message.type === "area-shot" && shot !== undefined) {
      framed.delete(message.shot)
      const { image } = message
      const type = image?.type || "image/png"
      const file = image ? new File([image], `screenshot.${type.split("/")[1]}`, { type }) : null
      captures.get(shot)?.settle(file)
      if (file && popover.value?.type === "new" && popover.value.shot === shot) {
        attachShot(file)
      }
    }
    if (message.type === "marker")
      popover.value = {
        type: "thread",
        id: message.id,
        requestId: options.comments?.value.find((comment) => comment.id === message.id)?.requestId,
        x: x(message.clientX),
        y: y(message.clientY),
      }
    if (message.type === "key") pressed(message.key, message.tool)
  }

  function pressed(key: Extract<PointerMessage, { type: "key" }>["key"], under?: ViewerTool) {
    if (key === "Escape") {
      if (!options.reviewOpen?.value) return dismiss()
      options.reviewOpen.value = false
      tool.value = "browse"
      selection.value = null
      beginFocus()
      return
    }
    if (key === "c" || key === "e") return commentOnSelection(key === "e")
    if (drop.value.kind === "app" && (under ?? "browse") === "browse") return
    if (key === "v") setTool("browse")
    const run = (action: () => boolean | undefined, control?: UiControl) => {
      if (options.onShortcut) options.onShortcut(key, action, control)
      else action()
    }
    if (key === "r") run(() => setTool("comment"))
    if (key === "s") run(() => setTool("measure"))
    if (key === "m") run(move, "rearrange")
    if (key === "u") run(() => toggleOverlay("rulers"))
    if (key === "x") run(() => toggleOverlay("xray"))
    if (key === "b") run(() => mark("marker"))
    if (key === "p") run(() => mark("pen"))
    if (key === "a") run(() => mark("arrow"))
    if (key === "t") run(() => mark("text"))
    if (key === "[" && tool.value === "mark") resize(-1)
    if (key === "]" && tool.value === "mark") resize(1)
  }

  function commentOnSelection(suggest = false) {
    if (commenting.value && selection.value) commentOn(selection.value, suggest)
  }

  function commentOn({ selector, quote, quoteContext, label, rect }: CommentedText, suggest = false) {
    dropShot()
    popover.value = {
      type: "new",
      pending: {
        kind: "text",
        selector,
        ox: 0,
        oy: 0,
        ow: 0,
        oh: 0,
        quote,
        quoteContext,
        label,
        ...(suggest ? { suggestion: quote } : {}),
      },
      x: rect.left,
      y: rect.bottom,
    }
    selection.value = null
  }

  function pickImage(area: Area, x: number, y: number) {
    if (!lightbox.value || !commenting.value) return
    const { selector, imageKey, alt, label, at, pdfPage, file } = lightbox.value
    dropShot()
    const shot = file ? capture(file) : undefined
    popover.value = {
      type: "new",
      pending:
        at !== undefined
          ? { kind: "image", selector, ...area, label, at }
          : pdfPage !== undefined
            ? { kind: "image", selector, ...area, label, pdfPage }
            : { kind: "image", selector, imageKey, ...area, label: (alt || "image").slice(0, MAX_COMMENT_LABEL) },
      x,
      y,
      ...(shot === undefined ? { start: true } : { shot }),
    }
    if (file) attachShot(file)
  }
  function attachShot(file: File) {
    options.shot?.(file)
    shotTaken = true
  }
  const imageDraft = computed(() =>
    popover.value?.type === "new" && popover.value.pending.kind === "image" && popover.value.pending.ow
      ? popover.value.pending
      : undefined,
  )

  return {
    selection,
    hasSelection,
    drawing,
    clearSelection,
    lightbox,
    popover,
    draftPlace,
    threadPlace,
    tool,
    frameTool,
    overlays,
    areaMode,
    canDrawArea,
    draftingArea,
    imageDraft,
    toggleArea,
    setTool,
    toggleOverlay,
    pen,
    penStyle,
    marks,
    finishing,
    moveCommentRequests,
    canMove,
    moves,
    designUnsent,
    forgetMoves,
    sendMoves,
    move,
    mark,
    resize,
    dismiss,
    awaitThread,
    beginFocus,
    isFocusCurrent,
    receive,
    pressSelectionBar,
    commentOnSelection,
    commentOn,
    pickImage,
    shotFor,
    attachShot,
    onCancelShot: cancelShot.on,
  }
}
