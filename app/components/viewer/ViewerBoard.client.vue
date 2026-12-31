<script setup lang="ts">
import type { Board, BoardElement, BoardIndexRepair } from "#shared/board"
import type { DropDetail } from "#shared/types"
import type { PointerDownState } from "@excalidraw/excalidraw/types"

const props = defineProps<{ drop: DropDetail; notice?: { at: number }; live?: boolean }>()
const emit = defineEmits<{ revision: [revision: number | null] }>()
const host = useTemplateRef<HTMLElement>("host")
const colorMode = useColorMode()
const state = ref<"loading" | "ready" | "failed">("loading")
const saving = ref(false)
const unsaved = ref<string>()
const readOnly = ref(true)

type Excalidraw = typeof import("@excalidraw/excalidraw")
type Api = import("@excalidraw/excalidraw/types").ExcalidrawImperativeAPI
type BoardSnapshot = { snapshot: Board; canEdit: boolean; decisionRevision: number }
let root: import("react-dom/client").Root | undefined
let stop: (() => Promise<unknown>) | undefined
let flushing: Promise<unknown> | undefined
let left = false
let excalidraw: Excalidraw | undefined
let board: Api | undefined
let editable = false
let boardChange: ((elements: readonly BoardElement[]) => void) | undefined
let wake: ((now: boolean, at?: number) => void) | undefined
let renderBoard = () => {}
let gesture: PointerDownState | undefined
let deferredVersion: number | undefined
const afterGesture = useTimeoutFn(
  () => {
    if (deferredVersion !== undefined) void takeVersion(deferredVersion)
  },
  0,
  { immediate: false },
)

onMounted(async () => {
  const id = props.drop.id
  const version = props.drop.version
  try {
    const [{ createElement }, { createRoot }, ex, data] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("@excalidraw/excalidraw"),
      $fetch<BoardSnapshot>(`/api/drops/${id}/board`, { query: { v: version } }),
      import("@excalidraw/excalidraw/index.css"),
    ])
    if (left) return
    excalidraw = ex
    editable = data.canEdit
    readOnly.value = !data.canEdit
    const elements = restoreSnapshot(ex, data.snapshot.elements)
    root = createRoot(host.value!)
    renderBoard = () =>
      root?.render(
        createElement(
          ex.Excalidraw,
          {
            initialData: {
              elements,
              appState: { viewBackgroundColor: "transparent" },
              scrollToContent: true,
            },
            theme: colorMode.value === "dark" ? "dark" : "light",
            viewModeEnabled: !editable,
            name: props.drop.title,
            UIOptions: {
              canvasActions: {
                loadScene: false,
                saveToActiveFile: false,
                export: false,
                clearCanvas: false,
                changeViewBackgroundColor: false,
                toggleTheme: false,
              },
              tools: { image: false },
            },
            excalidrawAPI: (ready: Api) => {
              board = ready
              if (import.meta.dev) Object.assign(window, { boardApi: ready })
              ;({ stop, onChange: boardChange, wake } = sync(ex, ready, data.snapshot.elements, data.canEdit, elements))
              emit("revision", data.decisionRevision)
              state.value = "ready"
              if (props.drop.version !== version) void takeVersion(props.drop.version)
            },
            onPointerDown: (_tool, pointer) => {
              if (editable) gesture = pointer
            },
            onPointerUp: (_tool, pointer) => {
              if (gesture !== pointer) return
              gesture = undefined
              if (deferredVersion !== undefined) afterGesture.start()
            },
            // SAFETY: Excalidraw's elements are plain objects with the fields BoardElement names.
            onChange: (changed: readonly unknown[]) => boardChange?.(changed as readonly BoardElement[]),
          },
          createElement(ex.MainMenu),
        ),
      )
    renderBoard()
    watch(() => colorMode.value, renderBoard)
  } catch (error) {
    reportClientError("board-load", error, { drop: id })
    state.value = "failed"
  }
})
useEventListener("pointercancel", (event) => gesture?.eventListeners.onUp?.(event))
const visibility = useDocumentVisibility()
const online = useOnline()
watch(
  () => props.notice,
  (notice) => wake?.(true, notice?.at),
)
watch(
  () => props.live,
  (live) => wake?.(Boolean(live)),
)
watch(
  () => visibility.value === "visible" && online.value,
  (back) => back && wake?.(true),
)
watch(() => props.drop.version, takeVersion)
async function takeVersion(version: number) {
  const ex = excalidraw
  const api = board
  const surface = host.value
  if (left || props.drop.version !== version || !ex || !api || !surface) return
  if (gesture) {
    deferredVersion = version
    return
  }
  deferredVersion = undefined
  surface.inert = true
  if (stop) flushing = stop()
  stop = undefined
  boardChange = undefined
  wake = undefined
  emit("revision", null)
  try {
    await flushing
    if (left || props.drop.version !== version) return
    flushing = undefined
    const data = await $fetch<BoardSnapshot>(`/api/drops/${props.drop.id}/board`, { query: { v: version } })
    if (left || props.drop.version !== version) return
    const changed = editable !== data.canEdit
    editable = data.canEdit
    readOnly.value = !data.canEdit
    const elements = restoreSnapshot(ex, data.snapshot.elements)
    api.updateScene({ elements, captureUpdate: ex.CaptureUpdateAction.NEVER })
    api.history.clear()
    ;({ stop, onChange: boardChange, wake } = sync(ex, api, data.snapshot.elements, data.canEdit, elements, true))
    if (changed) renderBoard()
    surface.inert = false
    emit("revision", data.decisionRevision)
  } catch (error) {
    if (left || props.drop.version !== version) return
    reportClientError("board-load", error, { drop: props.drop.id })
    state.value = "failed"
  }
}
onBeforeUnmount(() => {
  left = true
  void stop?.()
  root?.unmount()
})

const PADDING = 5
type Shape = { type: string; width: number; fontSize?: number }
function labelWidth(container: Shape) {
  if (container.type === "arrow") return Math.max(0.7 * container.width, 16 * 11)
  if (container.type === "ellipse") return Math.round((container.width / 2) * Math.SQRT2) - PADDING * 2
  if (container.type === "diamond") return Math.round(container.width / 2) - PADDING * 2
  return container.width - PADDING * 2
}
const FAMILIES = new Map([
  [1, "Virgil"],
  [2, "Helvetica"],
  [3, "Cascadia"],
  [5, "Excalifont"],
  [6, "Nunito"],
])
const fontOf = (text: { fontSize: number; fontFamily: number }) =>
  `${text.fontSize}px ${FAMILIES.get(text.fontFamily) ?? "Helvetica"}, Segoe UI Emoji`

function arrowMidpoint(points: ReadonlyArray<ReadonlyArray<number>>): [number, number] {
  if (!points.length) return [0, 0]
  const middle = Math.floor(points.length / 2)
  const middlePoint = points[middle]
  if (!middlePoint) return [0, 0]
  const [middleX, middleY] = middlePoint
  if (points.length % 2) return [middleX ?? 0, middleY ?? 0]
  const previousPoint = points[middle - 1]
  if (!previousPoint) return [middleX ?? 0, middleY ?? 0]
  const [x1, y1] = previousPoint
  const [x2, y2] = middlePoint
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return [0, 0]
  return [(x1 + x2) / 2, (y1 + y2) / 2]
}

let measuring: CanvasRenderingContext2D | null = null
function wrap(text: string, font: string, max: number) {
  measuring ??= document.createElement("canvas").getContext("2d")!
  measuring.font = font
  const ctx = measuring
  const measure = (line: string) => ctx.measureText(line).width
  const lines: { text: string; width: number }[] = []
  for (const paragraph of text.split("\n")) {
    let line = ""
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= max) {
        line = candidate
        continue
      }
      if (line) lines.push({ text: line, width: measure(line) })
      line = ""
      for (const char of word) {
        if (line && measure(line + char) > max) {
          lines.push({ text: line, width: measure(line) })
          line = ""
        }
        line += char
      }
    }
    lines.push({ text: line, width: measure(line) })
  }
  return lines
}

function restoreSnapshot(ex: Excalidraw, stored: BoardElement[]) {
  const indexed = stored
    .filter((element) => element.index)
    .sort((first, second) => {
      if (first.index === second.index) return 0
      return first.index! < second.index! ? -1 : 1
    })
  let nextIndexed = 0
  const ordered = stored.map((element) => (element.index ? indexed[nextIndexed++]! : element))
  const originals = new Map(ordered.map((element) => [element.id, element]))
  // SAFETY: restoreElements accepts persisted scene records and fills missing renderer fields and indices.
  return ex.restoreElements(ordered as never, null, { repairBindings: false }).map((element) => {
    const original = originals.get(element.id)
    return original ? { ...element, version: original.version, versionNonce: original.versionNonce } : element
  })
}

function restorePull(
  ex: Excalidraw,
  stored: BoardElement[],
  scene: ReturnType<Api["getSceneElementsIncludingDeleted"]>,
) {
  if (stored.length !== scene.length) return restoreSnapshot(ex, stored)
  const changed: BoardElement[] = []
  for (const [i, element] of stored.entries()) {
    const current = scene[i]
    if (!element.index || current?.id !== element.id || current.index !== element.index)
      return restoreSnapshot(ex, stored)
    if (element.version !== current.version || element.versionNonce !== current.versionNonce) changed.push(element)
  }
  if (!changed.length) return scene
  const restored = restoreSnapshot(ex, changed)
  if (restored.length !== changed.length) return restoreSnapshot(ex, stored)
  const updates = new Map(restored.map((element) => [element.id, element]))
  return scene.map((element) => updates.get(element.id) ?? element)
}

function layerIndexRepairs(stored: BoardElement[], restored: ReturnType<typeof restorePull>) {
  const originals = new Map(stored.map((element) => [element.id, element]))
  const repairs: BoardIndexRepair[] = []
  for (const { id, index } of restored) {
    const original = originals.get(id)
    if (original && index && index !== original.index) {
      const { version, versionNonce } = original
      repairs.push({ id, index, previousIndex: original.index ?? null, version, versionNonce })
    }
  }
  return repairs
}

let imageQueue = Promise.resolve()
const POLL_MS = 3000
const IDLE_POLL_MS = 30_000

function sync(
  ex: Excalidraw,
  api: Api,
  initial: BoardElement[],
  canEdit: boolean,
  restored = restoreSnapshot(ex, initial),
  keepView = false,
) {
  const id = props.drop.id
  const version = props.drop.version
  const known = new Map(initial.map((element) => [element.id, element.version]))
  const pending = new Map<string, BoardElement>()
  const queued = new Map<string, number>()
  let indexRepairs = canEdit ? layerIndexRepairs(initial, restored) : []

  let busy: Promise<unknown> = Promise.resolve()
  let failures = 0
  let stopped = false
  const saveDelay = ref(700)
  const saveTimer = useTimeoutFn(() => (busy = busy.then(save)), saveDelay, { immediate: false })
  let imageRevision = 0
  const imageDelay = ref(4000)
  const imageTimer = useTimeoutFn(
    () => {
      const revision = imageRevision
      imageQueue = imageQueue
        .then(() => images(revision))
        .catch((error: unknown) => {
          reportClientError("board-images", error, { drop: id })
        })
    },
    imageDelay,
    { immediate: false },
  )
  const imagesSoon = () => {
    imageRevision++
    imageTimer.stop()
    imageDelay.value = 4000
    if (!stopped) imageTimer.start()
  }
  const schedule = (delay = 700) => {
    if (stopped) return
    saveDelay.value = delay
    saveTimer.start()
  }
  let loaded = false
  const onChange = (elements: readonly BoardElement[]) => {
    if (!loaded && elements.length) {
      loaded = true
      measure()
    }
    if (!canEdit) return
    let any = false
    for (const element of elements)
      if (element.version > (queued.get(element.id) ?? known.get(element.id) ?? 0)) {
        pending.set(element.id, element)
        queued.set(element.id, element.version)
        any = true
      }
    if (any) {
      emit("revision", null)
      failures = 0
      schedule()
    }
  }

  async function save() {
    if (!pending.size) return
    const elements = structuredClone([...pending.values()])
    pending.clear()
    saving.value = true
    try {
      // doctor-disable-next-line nuxt/fetch/no-raw-fetch-in-setup -- a save, from Excalidraw's callbacks in the browser
      const { updatedAt } = await $fetch(`/api/drops/${id}/board`, {
        method: "POST",
        body: { elements, ...(indexRepairs.length && { indexRepairs }) },
      })
      lastSavedAt = updatedAt
      for (const element of elements) {
        if (element.version > (known.get(element.id) ?? 0)) known.set(element.id, element.version)
        if (!pending.has(element.id)) queued.delete(element.id)
      }
      failures = 0
      unsaved.value = undefined
      imagesSoon()
    } catch (error) {
      for (const element of elements) if (!pending.has(element.id)) pending.set(element.id, element)
      reportClientError("board-save", error, { drop: id })
      const status = httpStatus(error)
      if (status !== undefined && status >= 400 && status < 500 && status !== 429)
        unsaved.value = `Not saved: ${errorText(error)}`
      else {
        schedule(saveRetryDelay(++failures))
        unsaved.value = "Not saved. Trying again…"
      }
    } finally {
      saving.value = false
    }
    if (props.drop.decisions?.length && !unsaved.value && !stopped) await refreshScene()
  }

  async function pull() {
    if (stopped) return
    const data = await $fetch<BoardSnapshot>(`/api/drops/${id}/board`, { query: { v: version } })
    if (stopped) return
    quiet++
    const currentScene = api.getSceneElementsIncludingDeleted()
    const local = new Map(currentScene.map((element) => [element.id, element]))
    const remote = restorePull(ex, data.snapshot.elements, currentScene)
    if (canEdit) indexRepairs = layerIndexRepairs(data.snapshot.elements, remote)
    const newer: Readonly<typeof remote> = remote.filter((element) => {
      const current = local.get(element.id)
      return (
        !current ||
        element.version > current.version ||
        (element.version === current.version &&
          (element.versionNonce < current.versionNonce ||
            (element.versionNonce === current.versionNonce && element.index !== current.index)))
      )
    })
    for (const element of data.snapshot.elements)
      if (element.version > (known.get(element.id) ?? 0)) known.set(element.id, element.version)
    if (newer.length) {
      quiet = 0
      // SAFETY: these are ordered elements restored from the remote snapshot; only the remote brand is missing.
      const remoteElements = newer as Parameters<Excalidraw["reconcileElements"]>[1]
      const elements = ex.reconcileElements(api.getSceneElementsIncludingDeleted(), remoteElements, api.getAppState())
      api.updateScene({ elements, captureUpdate: ex.CaptureUpdateAction.NEVER })
      measure()
      imagesSoon()
    }
    const scene = api.getSceneElementsIncludingDeleted()
    const matches =
      !pending.size &&
      scene.length === remote.length &&
      scene.every((element, index) => {
        const saved = remote[index]
        return (
          saved?.id === element.id &&
          saved.version === element.version &&
          saved.versionNonce === element.versionNonce &&
          saved.index === element.index
        )
      })
    emit("revision", matches ? data.decisionRevision : null)
  }
  const refreshScene = () => pull().catch((error: unknown) => reportClientError("board-pull", error, { drop: id }))
  let quiet = 0
  let pulling = false
  let again = false
  let pulledAt = 0
  let lastSavedAt: number | undefined
  const pollDelay = ref(POLL_MS)
  const poll = useTimeoutFn(pollNow, pollDelay, { immediate: false })
  function pollNow() {
    poll.stop()
    // doctor-disable-next-line nuxt/hydration/no-browser-global-in-universal-code -- sync() starts only once Excalidraw has mounted, and afterGesture never starts on the server
    if (stopped || document.hidden) return
    if (pulling) {
      again = true
      return
    }
    pulling = true
    busy = busy.then(refreshScene).finally(() => {
      pulling = false
      pulledAt = Date.now()
      if (!again) return pollLater()
      again = false
      pullSoon()
    })
  }
  function pullSoon() {
    if (pulling) {
      again = true
      return
    }
    pollDelay.value = Math.max(0, pulledAt + POLL_MS - Date.now())
    poll.start()
  }
  function pollLater() {
    if (stopped) return
    pollDelay.value = props.live ? Math.min(POLL_MS * 2 ** quiet, IDLE_POLL_MS) : POLL_MS
    poll.start()
  }
  function nudge(now: boolean, at?: number) {
    if (at !== undefined) {
      if (pulling) again = true
      else void busy.finally(() => !stopped && at !== lastSavedAt && pullSoon())
      return
    }
    quiet = 0
    if (now) pollNow()
    else pollLater()
  }
  pollLater()

  type Element = ReturnType<Api["getSceneElementsIncludingDeleted"]>[number]
  const next = <T extends Element>(element: T, fields: Partial<T>) =>
    // SAFETY: spreading an Element and Partial<T> preserves the concrete element shape for this generic helper.
    ({
      ...element,
      ...fields,
      ...(canEdit && { version: element.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) }),
    }) as T

  function measure() {
    const scene = api.getSceneElementsIncludingDeleted()
    const byId = new Map(scene.map((element) => [element.id, element]))
    const changed = new Map<string, (typeof scene)[number]>()
    for (const element of scene) {
      if (element.isDeleted || element.type !== "text" || !element.customData?.fit) continue
      const { fit: _, ...customData } = element.customData
      const container = element.containerId ? byId.get(element.containerId) : undefined
      const lines = wrap(element.originalText, fontOf(element), container ? labelWidth(container) : element.width)
      const width = Math.max(...lines.map((line) => line.width))
      const height = lines.length * element.fontSize * element.lineHeight
      const fields = { text: lines.map((line) => line.text).join("\n"), width, height, customData }
      if (!container) {
        changed.set(element.id, next(element, { ...fields, width: element.width }))
        continue
      }
      let box = container
      if (container.type !== "arrow" && height + PADDING * 2 > container.height) {
        box = next(container, { height: height + PADDING * 4 })
        changed.set(container.id, box)
      }
      const [dx, dy] = container.type === "arrow" ? arrowMidpoint(container.points) : [box.width / 2, box.height / 2]
      const cx = box.x + dx
      const cy = box.y + dy
      changed.set(element.id, next(element, { ...fields, x: cx - width / 2, y: cy - height / 2 }))
    }
    if (!changed.size) return
    api.updateScene({
      elements: scene.map((element) => changed.get(element.id) ?? element),
      captureUpdate: ex.CaptureUpdateAction.NEVER,
    })
  }

  const fit = useRafFn(
    () => api.scrollToContent(api.getSceneElements(), { fitToViewport: true, viewportZoomFactor: 0.95, maxZoom: 1 }),
    { once: true, immediate: !keepView },
  )

  async function images(revision: number) {
    const stale = () => stopped || queued.size > 0 || revision !== imageRevision
    if (!canEdit || stale()) return
    const elements = api.getSceneElements()
    if (!elements.length) return
    const render = async (frame: (typeof elements)[number] | null) => {
      const blob = await ex.exportToBlob({
        elements,
        files: api.getFiles(),
        // SAFETY: exportToBlob accepts an Excalidraw element or null; this frame is one of the scene elements.
        exportingFrame: frame as never,
        appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
        exportPadding: 24,
        mimeType: "image/png",
        getDimensions: (width: number, height: number) => {
          const scale = Math.min(2, 1600 / Math.max(width, height, 1))
          return { width: width * scale, height: height * scale, scale }
        },
      })
      return base64(new Uint8Array(await blob.arrayBuffer()))
    }
    const frames = elements.filter((element) => element.type === "frame").slice(0, 20)
    const out = []
    for (const frame of [null, ...frames]) {
      const png = await render(frame)
      if (stale()) return
      out.push({ frame: frame?.id ?? "overview", png })
    }
    // doctor-disable-next-line nuxt/fetch/no-raw-fetch-in-setup -- an upload, from Excalidraw's callbacks in the browser
    await $fetch(`/api/drops/${id}/board/images`, { method: "POST", body: { images: out } })
  }
  if (canEdit) {
    imageDelay.value = 1500
    imageTimer.start()
  }

  const flush = () => void save()
  // doctor-disable-next-line vue/lifecycle/require-cleanup -- the returned stop() removes it, from onBeforeUnmount
  window.addEventListener("pagehide", flush)
  return {
    onChange,
    wake: nudge,
    stop: () => {
      stopped = true
      window.removeEventListener("pagehide", flush)
      fit.pause()
      poll.stop()
      imageTimer.stop()
      saveTimer.stop()
      return busy.then(save)
    },
  }
}
</script>

<template>
  <div class="relative min-h-0 flex-1">
    <div ref="host" class="board absolute inset-0" />
    <div v-if="state !== 'ready'" class="absolute inset-0 grid place-items-center text-sm text-muted">
      <span v-if="state === 'loading'" class="flex items-center gap-2">
        <Icon name="i-mingcute-loading-line" class="size-4 animate-spin" />
        Loading the board…
      </span>
      <span v-else>This board couldn't be opened. Reload to try again.</span>
    </div>
    <div
      v-if="state === 'ready'"
      class="pointer-events-none absolute top-3 left-1/2 z-[300] -translate-x-1/2 text-xs"
      :class="unsaved && !readOnly ? 'text-error' : 'text-dimmed'"
      aria-live="polite"
    >
      {{ readOnly ? "View only" : saving ? "Saving…" : (unsaved ?? "") }}
    </div>
  </div>
</template>

<style>
/*
 * Excalidraw's interface in Drop's tokens (shared/theme.css, app/assets/css/main.css), laid out like a Drop page: the
 * tools sit in one bar at the bottom, as in Figma or tldraw, the main menu is gone (Drop's header holds the board's
 * actions, and Help stays in the footer), and panels and the bar are popovers with a hairline. The drawings keep
 * Excalidraw's look: the canvas and its shapes aren't interface. `.theme--dark` is listed so these beat Excalidraw's
 * own dark values; Drop's tokens follow `.dark` by themselves.
 */
.board .excalidraw,
.board .excalidraw.theme--dark {
  --ui-font: var(--font-sans, inherit);
  --color-primary: var(--ui-primary);
  --color-primary-darker: var(--ui-primary);
  --color-primary-darkest: var(--ui-primary);
  --color-primary-light: var(--ui-bg-accented);
  --color-primary-hover: var(--ui-primary);
  --island-bg-color: var(--popover);
  --default-bg-color: var(--ui-bg);
  --input-bg-color: var(--ui-bg);
  --text-primary-color: var(--ui-text-highlighted);
  --icon-fill-color: var(--ui-text);
  --default-border-color: var(--ui-border);
  --button-hover-bg: var(--ui-bg-elevated);
  --color-surface-primary-container: var(--ui-bg-inverted);
  --color-on-primary-container: var(--ui-text-inverted);
  --border-radius-lg: var(--radius);
  --shadow-island: 0 1px 2px rgb(0 0 0 / 0.05), 0 4px 12px -2px rgb(0 0 0 / 0.08), inset 0 0 0 1px var(--ui-border);
}
.dark .board .excalidraw {
  --shadow-island: 0 1px 2px rgb(0 0 0 / 0.3), 0 4px 12px -2px rgb(0 0 0 / 0.4), inset 0 0 0 1px var(--ui-border);
}

/* The main menu's button, and the library, which holds people's saved shapes in their own browser. */
.board .excalidraw .main-menu-trigger,
.board .excalidraw .default-sidebar-trigger {
  display: none;
}

/* The tool bar, at the bottom in the middle, level with the zoom and help in the footer; its hint shows above it. */
.board .excalidraw:not(.excalidraw--mobile) .shapes-section {
  position: absolute;
  bottom: 0;
  left: 50%;
  translate: -50% 0;
}
.board .excalidraw:not(.excalidraw--mobile) .shapes-section .HintViewer {
  top: auto;
  bottom: 100%;
  margin: 0 0 0.5rem;
  color: var(--ui-text-dimmed);
}
.board .excalidraw .App-toolbar .Island {
  padding: 0.25rem;
}
.board .excalidraw .App-toolbar .ToolIcon__icon {
  border-radius: calc(var(--radius) * 0.8);
}
/* Each tool's shortcut is in its tooltip; the digits under every icon were noise. */
.board .excalidraw .App-toolbar .ToolIcon__keybinding {
  display: none;
}
</style>
