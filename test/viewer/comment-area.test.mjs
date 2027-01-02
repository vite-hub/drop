import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import {
  computed,
  createRenderer,
  effectScope,
  h,
  nextTick,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  watch,
  watchEffect,
} from "vue"
import { createEventHook, createInjectionState, useEventListener, useFileDialog, useTimeoutFn } from "@vueuse/core"
import { useViewerAnnotations } from "../../app/composables/useViewerAnnotations.ts"
import { useViewerFrame } from "../../app/composables/useViewerFrame.ts"
import { useImagePicks } from "../../app/composables/useImagePicks.ts"
import { MARK_COLORS, MARK_TIPS } from "../../shared/utils/marker.ts"

for (const [name, value] of Object.entries({
  computed,
  reactive,
  ref,
  shallowRef,
  watch,
  watchEffect,
  onMounted,
  onScopeDispose,
  createEventHook,
  createInjectionState,
  useEventListener,
  useFileDialog,
  useTimeoutFn,
  useImagePicks,
  MARK_COLORS,
  MARK_TIPS,
}))
  vi.stubGlobal(name, value)
const { provideReviewDraft, injectReviewDraft } = await import("../../app/composables/useReviewDraft.ts")
const scopes = []
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))
function viewer(kind = "markdown", optionsOverride = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const shots = []
  const reviewOpen = ref(false)
  const options = {
    drop: ref({ kind, canComment: true }),
    editing: ref(false),
    enabled: ref(true),
    reviewOpen,
    shot: (file) => shots.push(file),
    shots,
    ...optionsOverride,
  }
  return { ...options, ...scope.run(() => useViewerAnnotations(options)) }
}

test("a draft text selection holds the reader without enabling annotation controls", () => {
  const state = viewer("markdown", { enabled: ref(false) })
  const frame = { top: 0, left: 0, scale: 1 }
  const selected = {
    type: "selection",
    quote: "Draft text",
    selector: "p",
    label: "Paragraph",
    rect: { top: 0, left: 0, bottom: 10, right: 50 },
  }
  state.receive(selected, frame)
  assert.equal(state.hasSelection.value, true)
  assert.equal(state.selection.value, null)
  state.commentOnSelection()
  assert.equal(state.popover.value, null)
  state.receive({ type: "selection", clear: true }, frame)
  assert.equal(state.hasSelection.value, false)
})

test("entering a prototype canvas clears inspection and blocks toolbar and frame shortcuts", () => {
  const canvas = ref(false)
  const pressed = []
  const state = viewer("html", {
    canvas,
    onShortcut: (key, action) => {
      if (action()) pressed.push(key)
    },
  })
  state.setTool("measure")
  state.toggleOverlay("xray")
  assert.equal(state.frameTool.value, "measure")
  assert.equal(state.overlays.xray, true)

  canvas.value = true
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.overlays.xray, false)

  state.setTool("measure")
  state.toggleOverlay("xray")
  for (const key of ["s", "x"]) state.receive({ type: "key", key }, frame)
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.overlays.xray, false)
  assert.deepEqual(pressed, [])

  canvas.value = false
  for (const key of ["s", "x"]) state.receive({ type: "key", key }, frame)
  assert.equal(state.frameTool.value, "measure")
  assert.equal(state.overlays.xray, true)
  assert.deepEqual(pressed, ["s", "x"])
})
const frame = { left: 0, top: 0, scale: 1 }

// useViewerFrame over a stubbed frame: receive hands it a message from the page, sent lists what it sends there.
async function withFrame(annotations, options, run, ready = false) {
  let receive
  const sent = []
  const globals = {
    useCopy: () => ({ copy: () => {} }),
    useColorMode: () => ref("light"),
    useMounted: () => ref(false),
    useBase64: () => ({ base64: ref("") }),
    useAttachmentData: () => ({}),
    useRequestURL: () => new URL("http://localhost"),
    useDocFrames: () => ({ element: ref(null), spareElements: () => [] }),
    useDocEmbeds: () => ({}),
    useDebounceFn: (fn) => fn,
    useEventListener: () => {},
    useToast: () => ({ add: () => {} }),
    useViewerQuiz: () => ({ receive: () => {} }),
    useDropFrame: (_frame, _origin, _spares, handler) => {
      receive = handler
      return { ready: ref(ready), send: (message) => sent.push(message) }
    },
  }
  const previous = Object.fromEntries(Object.keys(globals).map((name) => [name, globalThis[name]]))
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  try {
    scopes.at(-1).run(() =>
      useViewerFrame({
        drop: annotations.drop,
        frame: ref(null),
        app: { files: ref({}), pages: ref([]), page: ref(""), location: ref("/") },
        pinned: ref([]),
        inset: ref(0),
        bottom: ref(0),
        width: ref("readable"),
        annotations,
        ...options,
      }),
    )
    await run((message) => receive(message, frame), sent)
  } finally {
    for (const [name, value] of Object.entries(previous)) vi.stubGlobal(name, value)
  }
}

test("frame shortcut overrides leave app browse and active Marker controls intact", async () => {
  const pressed = []
  const overridden = new Set(["z", "b", "s", "u", "x"])
  const annotations = viewer("app", {
    onShortcut: (key, action) => {
      if (action()) pressed.push(key)
    },
  })
  const options = {
    toggleZen: () => pressed.push("z"),
    skipLegacyShortcut: (key, tool) => overridden.has(key) && !(tool === "mark" && key === "b"),
  }
  await withFrame(annotations, options, (receive) => {
    receive({ type: "key", key: "z", tool: "browse" }, frame)
    receive({ type: "key", key: "b", tool: "browse" }, frame)
    assert.deepEqual(pressed, [])
    assert.equal(annotations.frameTool.value, "browse")
    for (const key of overridden) receive({ type: "key", key, tool: "comment" }, frame)
    assert.deepEqual(pressed, [])
    assert.equal(annotations.frameTool.value, "browse")
    assert.equal(annotations.overlays.rulers, false)
    assert.equal(annotations.overlays.xray, false)
    overridden.clear()
    receive({ type: "key", key: "z", tool: "comment" }, frame)
    receive({ type: "key", key: "b", tool: "comment" }, frame)
    assert.deepEqual(pressed, ["z", "b"])
    assert.equal(annotations.frameTool.value, "mark")
    overridden.add("b")
    receive({ type: "key", key: "p", tool: "mark" }, frame)
    receive({ type: "key", key: "b", tool: "mark" }, frame)
    assert.equal(annotations.penStyle.value.tool, "marker")
    receive({ type: "marks", count: 1 }, frame)
    annotations.finishing.value = true
    receive({ type: "mark-retry" }, frame)
    assert.equal(annotations.finishing.value, false)
    assert.equal(annotations.frameTool.value, "mark")
    assert.equal(annotations.marks.value, 1)
  })
})

test("Comment while moving asks to comment on the edits not sent yet", () => {
  const state = viewer("html")
  state.move()
  state.receive({ type: "moves", undo: true, redo: false, rev: 1 }, frame)
  const asked = state.moveCommentRequests.value
  state.setTool("comment")
  assert.equal(state.frameTool.value, "move")
  assert.equal(state.moveCommentRequests.value, asked + 1)

  // With nothing left to send, Comment switches tools.
  state.moves.sent = 1
  state.setTool("comment")
  assert.equal(state.frameTool.value, "comment")
})

test("the edits outlive Design mode and their comment, and a page that loads again has none", async () => {
  const annotations = viewer("html")
  const loaded = ref(true)
  const run = async (receive) => {
    annotations.move()
    receive({ type: "moves", undo: true, redo: false, rev: 1 }, frame)
    annotations.setTool("browse")
    assert.equal(annotations.moves.undo, true)
    assert.equal(annotations.designUnsent.value, true)

    // Picking an element says so again, with nothing new to send.
    annotations.moves.sent = 1
    receive({ type: "moves", undo: true, redo: false, rev: 1 }, frame)
    assert.equal(annotations.designUnsent.value, false)
    receive({ type: "moves", undo: true, redo: false, rev: 2 }, frame)
    assert.equal(annotations.designUnsent.value, true)

    loaded.value = false
    assert.equal(annotations.moves.undo, false)
    assert.equal(annotations.designUnsent.value, false)
  }
  await withFrame(annotations, {}, run, loaded)
})

test("Move covers the page before its tool has loaded", async () => {
  const annotations = viewer("html")
  await withFrame(
    annotations,
    {},
    async (_receive, sent) => {
      annotations.move()
      await vi.waitFor(() => assert.ok(sent.at(-1)?.move))
      const asked = sent.filter((message) => message.type === "tool" && message.tool === "move")
      assert.deepEqual(asked[0], { type: "tool", tool: "move" })
      assert.equal(typeof asked.at(-1).move.code, "string")
    },
    true,
  )
})

const area = {
  type: "area",
  selector: "body",
  label: "Page",
  ox: 10,
  oy: 20,
  ow: 100,
  oh: 200,
  rect: { left: 10, top: 20, right: 110, bottom: 220 },
}

for (const kind of ["markdown", "html", "app", "image"]) {
  test(`${kind}: Comments permits an optional drag without creating a selection`, () => {
    const state = viewer(kind)
    assert.equal(state.frameTool.value, "browse")
    state.reviewOpen.value = true
    assert.equal(state.frameTool.value, "comment")
    assert.equal(state.popover.value, null)
    state.receive(area, frame)
    assert.equal(state.popover.value.pending.kind, "area")
    assert.equal(state.reviewOpen.value, true)
    assert.equal(state.draftingArea.value, true)
    state.popover.value = null
    assert.equal(state.frameTool.value, "comment")
  })
}

test("closing Comments or pressing Escape restores browsing and keeps an unsent area", () => {
  const state = viewer()
  state.reviewOpen.value = true
  state.receive(area, frame)
  const pending = state.popover.value
  state.reviewOpen.value = false
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.draftingArea.value, true)
  assert.equal(state.popover.value, pending)
  state.reviewOpen.value = true
  state.receive({ type: "key", key: "Escape", tool: "comment" }, frame)
  assert.equal(state.reviewOpen.value, false)
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.popover.value, pending)
})

test("R still enables area selection; V gives the page its clicks back", () => {
  const state = viewer()
  state.receive({ type: "key", key: "r", tool: "browse" }, frame)
  assert.equal(state.frameTool.value, "comment")
  state.reviewOpen.value = true
  state.receive({ type: "key", key: "v", tool: "comment" }, frame)
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.reviewOpen.value, false)
})

test("the Marker: B takes it up, [ and ] size the tip, and its snapshot opens a new comment back under Browse", () => {
  const state = viewer("html")
  state.receive({ type: "key", key: "b", tool: "browse" }, frame)
  assert.equal(state.frameTool.value, "mark")
  assert.deepEqual(state.penStyle.value, { tool: "marker", color: "#ec4899", width: 14 })
  state.receive({ type: "key", key: "a", tool: "mark" }, frame)
  state.receive({ type: "key", key: "]", tool: "mark" }, frame)
  state.receive({ type: "key", key: "]", tool: "mark" }, frame)
  state.receive({ type: "key", key: "]", tool: "mark" }, frame)
  assert.deepEqual(state.penStyle.value, { tool: "arrow", color: "#ec4899", width: 8 })
  state.receive({ type: "marks", count: 2 }, frame)
  assert.equal(state.marks.value, 2)
  state.receive({ ...area, quote: "Not monthly demand.", shot: 1 }, frame)
  assert.equal(state.frameTool.value, "browse")
  assert.equal(state.popover.value.pending.quote, "Not monthly demand.")
  const image = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" })
  state.receive({ type: "area-shot", shot: 1, image }, frame)
  assert.equal(state.shots[0].type, "image/webp")
  // The viewer opens Comments for the new comment, and the strokes stay drawn while it's written.
  state.reviewOpen.value = true
  assert.equal(state.draftingArea.value, true)
})

test("the Marker stays off where areas can't be drawn, and Escape puts it down", () => {
  const state = viewer("board")
  state.receive({ type: "key", key: "b", tool: "browse" }, frame)
  assert.equal(state.frameTool.value, "browse")
  const doc = viewer()
  doc.mark("pen")
  assert.equal(doc.frameTool.value, "mark")
  doc.receive({ type: "key", key: "Escape", tool: "mark" }, frame)
  assert.equal(doc.frameTool.value, "browse")
  // A plain area from the Comment tool takes no quote, whatever the frame sent.
  doc.receive({ ...area, quote: "stray" }, frame)
  assert.equal(doc.popover.value.pending.quote, undefined)
})

test("reading a thread does not let a drag replace a reply", () => {
  const state = viewer()
  state.reviewOpen.value = true
  state.receive({ type: "marker", id: "thread", clientX: 0, clientY: 0 }, frame)
  assert.equal(state.frameTool.value, "browse")
  state.popover.value = null
  assert.equal(state.frameTool.value, "comment")
})

test("area selection respects permissions, edit/diff state, lightboxes, and file capabilities", () => {
  const state = viewer()
  state.reviewOpen.value = true
  for (const gate of [state.editing, state.enabled]) {
    const initial = gate.value
    gate.value = !initial
    assert.equal(state.frameTool.value, "browse")
    gate.value = initial
  }
  state.drop.value.canComment = false
  assert.equal(state.frameTool.value, "browse")
  state.drop.value.canComment = true
  state.lightbox.value = { src: "image.png" }
  assert.equal(state.frameTool.value, "browse")
  state.lightbox.value = null
  for (const kind of ["file", "board", "folder", "site"]) {
    state.drop.value.kind = kind
    assert.equal(state.frameTool.value, "browse")
  }
})

test("text, mentions and attached images survive plain/area composer replacement, then release on leaving the viewer", async () => {
  // A minimal Vue host exercises real provide/inject and component cleanup without a browser.
  const node = () => ({ children: [], parent: null })
  const renderer = createRenderer({
    createElement: node,
    createText: node,
    createComment: node,
    insert(child, parent) {
      child.parent = parent
      parent.children.push(child)
    },
    remove(child) {
      child.parent.children = child.parent.children.filter((item) => item !== child)
    },
    parentNode: (child) => child.parent,
    nextSibling: () => null,
    patchProp() {},
    setText() {},
    setElementText() {},
  })
  const mode = ref("plain")
  let draft, composer
  const reply = ref("")
  const author = ref({ id: "ada" })
  const stored = new Map()
  vi.stubGlobal("useMe", () => ({ data: author, status: ref("success") }))
  vi.stubGlobal("localStorage", {
    getItem: (key) => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  })
  const Composer = {
    setup() {
      composer = injectReviewDraft()
      return () => h("div")
    },
  }
  const app = renderer.createApp({
    setup() {
      draft = provideReviewDraft(() => "shared-drop")
      draft.persist(reply, () => {}, "thread")
      return () => h(Composer, { key: mode.value })
    },
  })
  app.mount(node())
  const image = new File(["image"], "feedback.png", { type: "image/png" })
  draft.body.value = "Keep this feedback @Ana Ruiz"
  draft.mentions.value = ["ana"]
  const lookup = draft.rememberPeople([{ id: "ana", name: "Ana Ruiz" }])
  await Promise.resolve()
  assert.deepEqual(draft.people.value, []) // Publication must wait beyond the native input event's microtasks.
  await lookup
  draft.images.drop({ dataTransfer: { files: [image] }, preventDefault() {} })
  const preview = draft.images.picks.value[0].previewUrl
  for (const next of ["area", "plain"]) {
    mode.value = next
    await nextTick()
    assert.equal(composer.body.value, "Keep this feedback @Ana Ruiz")
    assert.deepEqual(composer.mentions.value, ["ana"])
    assert.deepEqual(composer.people.value, [{ id: "ana", name: "Ana Ruiz" }])
    assert.deepEqual(composer.images.files.value, [image])
    assert.equal((await fetch(preview)).status, 200)
  }
  // A send empties the draft at once: the comment waits in the outbox, and the next one can start.
  composer.clear()
  assert.equal(draft.body.value, "")
  assert.deepEqual(composer.mentions.value, [])
  assert.deepEqual(composer.people.value, [])
  assert.deepEqual(composer.images.files.value, [])
  await assert.rejects(fetch(preview))
  draft.body.value = "Ada's own draft"
  reply.value = "Thread draft"
  app.unmount()
  reply.value = ""

  const page = ref("shared-drop")
  const reload = renderer.createApp({
    setup() {
      draft = provideReviewDraft(
        () => "page:" + page.value,
        () => "shared-drop",
      )
      draft.persist(reply, () => {}, "thread")
      return () => h("div")
    },
  })
  reload.mount(node())
  assert.equal(draft.body.value, "Ada's own draft")
  assert.equal(reply.value, "Thread draft")
  page.value = "another-page"
  assert.equal(reply.value, "")
  assert.equal(draft.body.value, "")
  draft.body.value = "Another page"
  page.value = "shared-drop"
  assert.equal(reply.value, "Thread draft")
  assert.equal(draft.body.value, "Ada's own draft")
  author.value = null
  assert.equal(reply.value, "")
  assert.equal(draft.body.value, "")
  draft.body.value = "Guest draft"
  author.value = { id: "bea" }
  assert.equal(draft.body.value, "")
  draft.body.value = "Bea's own draft"
  author.value = { id: "ada" }
  assert.equal(draft.body.value, "Ada's own draft")
  reload.unmount()
})

test("a screenshot that takes a heavy page's 2.5 s after Send still joins its comment", async () => {
  vi.useFakeTimers()
  try {
    const state = viewer("html")
    state.reviewOpen.value = true
    state.receive({ ...area, shot: 1 }, frame)
    const shot = state.shotFor(state.popover.value.shot)
    state.popover.value = null
    await vi.advanceTimersByTimeAsync(2500)
    state.receive({ type: "area-shot", shot: 1, image: new Blob([new Uint8Array([1])], { type: "image/webp" }) }, frame)
    assert.equal((await shot)?.size, 1)
  } finally {
    vi.useRealTimers()
  }
})

test("a screenshot that comes in after the next area started lands on its own comment only", async () => {
  const state = viewer("html")
  state.reviewOpen.value = true
  state.receive({ ...area, shot: 1 }, frame)
  const first = state.popover.value.shot
  const firstShot = state.shotFor(first, 10_000)
  // Send closes the composer before the picture is in, and the reviewer draws the next area at once.
  state.popover.value = null
  state.receive({ ...area, shot: 2 }, frame)
  const second = state.popover.value.shot
  assert.notEqual(second, first)
  const secondShot = state.shotFor(second, 10_000)
  const one = new Blob([new Uint8Array([1])], { type: "image/png" })
  state.receive({ type: "area-shot", shot: 1, image: one }, frame)
  const landed = await firstShot
  assert.ok(landed instanceof File)
  assert.equal(landed.size, 1)
  // The second comment's draft never sees the first picture.
  assert.deepEqual(state.shots, [])
  const two = new Blob([new Uint8Array([2, 2])], { type: "image/webp" })
  state.receive({ type: "area-shot", shot: 2, image: two }, frame)
  assert.equal((await secondShot).size, 2)
  assert.equal(state.shots.length, 1)
  assert.equal(state.shots[0].size, 2)
  // Asked again, a capture answers the same picture; one that never comes in answers null at the cap.
  assert.equal((await state.shotFor(first, 0)).size, 1)
  state.popover.value = null
  state.receive({ ...area, shot: 3 }, frame)
  assert.equal(await state.shotFor(state.popover.value.shot, 5), null)
  assert.equal(await state.shotFor(undefined), null)
})

test("a text draft keeps the selection context through the frame", () => {
  const state = viewer()
  const quoteContext = { prefix: "One apple. ", suffix: " pear." }
  state.receive(
    {
      type: "selection",
      quote: "One",
      quoteContext,
      selector: "p",
      label: "Paragraph",
      rect: { top: 0, left: 0, bottom: 10, right: 50 },
    },
    { top: 0, left: 0, scale: 1 },
  )
  state.commentOnSelection()
  assert.deepEqual(state.popover.value.pending.quoteContext, quoteContext)
})

test("dismissing or replacing an unsent area draft cancels its in-flight screenshot, while sending keeps it", () => {
  const state = viewer("html")
  const cancelled = []
  state.onCancelShot((shot) => cancelled.push(shot))
  state.reviewOpen.value = true

  state.receive({ ...area, shot: 1 }, frame)
  state.popover.value = null
  assert.deepEqual(cancelled, [1], "closing without sending cancels the in-flight capture")

  state.receive({ ...area, shot: 2 }, frame)
  state.receive({ ...area, shot: 3 }, frame)
  assert.deepEqual(cancelled, [1, 2], "drawing a new area before sending cancels the previous capture")

  // Claiming shot 3 via shotFor (as Send does) keeps it alive after the popover closes.
  void state.shotFor(state.popover.value.shot, 10_000)
  state.popover.value = null
  assert.deepEqual(cancelled, [1, 2])
})

test("a reloaded frame's first shot replaces the old capture without cancelling itself", () => {
  const state = viewer("html")
  const cancelled = []
  state.onCancelShot((shot) => cancelled.push(shot))
  state.reviewOpen.value = true

  state.receive({ ...area, shot: 1 }, frame)
  // The frame reloads before shot 1 arrives, and numbers its next shot 1 again.
  state.receive({ ...area, shot: 1 }, frame)
  assert.deepEqual(cancelled, [])
})

test("pressing the selection bar holds a text selection past an iframe clear, then cleans up if the tap cancels", () => {
  vi.useFakeTimers()
  const listeners = new Map()
  const fakeWindow = {
    addEventListener(type, fn) {
      listeners.set(type, fn)
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type)
    },
  }
  const previousWindow = globalThis.window
  vi.stubGlobal("window", fakeWindow)
  try {
    const state = viewer()
    const selected = {
      type: "selection",
      quote: "Webhook",
      selector: "h2",
      label: "Webhook de Drop",
      rect: { top: 80, left: 40, bottom: 100, right: 140 },
    }

    // A slow press keeps the selection until commentOnSelection runs, then allows the follow-up clear to reset hasSelection.
    state.receive(selected, frame)
    state.pressSelectionBar()
    state.receive({ type: "selection", clear: true }, frame)
    assert.equal(state.selection.value?.quote, "Webhook")
    assert.equal(state.hasSelection.value, true)
    listeners.get("pointerup")?.()
    state.commentOnSelection()
    assert.equal(state.popover.value?.type, "new")
    assert.equal(state.popover.value?.pending.quote, "Webhook")
    state.receive({ type: "selection", clear: true }, frame)
    assert.equal(state.hasSelection.value, false)

    // A cancelled tap that already received a clear drops the selection 300ms after pointerup.
    state.popover.value = null
    state.receive(selected, frame)
    state.pressSelectionBar()
    state.receive({ type: "selection", clear: true }, frame)
    listeners.get("pointerup")?.()
    assert.equal(state.selection.value?.quote, "Webhook")
    vi.advanceTimersByTime(299)
    assert.equal(state.selection.value?.quote, "Webhook")
    vi.advanceTimersByTime(1)
    assert.equal(state.selection.value, null)
    assert.equal(state.hasSelection.value, false)

    // A cancelled tap with no clear from the iframe leaves the selection open.
    state.receive(selected, frame)
    state.pressSelectionBar()
    listeners.get("pointercancel")?.()
    vi.advanceTimersByTime(300)
    assert.equal(state.selection.value?.quote, "Webhook")
    assert.equal(state.hasSelection.value, true)
  } finally {
    vi.stubGlobal("window", previousWindow)
    vi.useRealTimers()
  }
})

test("design edits count as sent only once their comment is kept", async () => {
  const state = viewer("html")
  const edit = (rev) => state.receive({ type: "moves", undo: true, redo: false, rev }, { top: 0, left: 0, scale: 1 })
  edit(1)
  await state.sendMoves(Promise.resolve({ error: "The browser didn't save it." }))
  assert.equal(state.designUnsent.value, true)

  await state.sendMoves(Promise.resolve({ value: { delivery: { status: "failed" } } }))
  assert.equal(state.designUnsent.value, true)

  const saving = Promise.withResolvers()
  const sent = state.sendMoves(saving.promise)
  assert.equal(state.designUnsent.value, true)
  saving.resolve({ value: { id: "c1" } })
  assert.deepEqual(await sent, { value: { id: "c1" } })
  assert.equal(state.designUnsent.value, false)

  // An older save finishing last cannot undo a newer successful save.
  edit(2)
  const older = Promise.withResolvers()
  const pending = state.sendMoves(older.promise)
  edit(3)
  await state.sendMoves(Promise.resolve({ value: { id: "newer" } }))
  older.resolve({ value: { id: "older" } })
  await pending
  assert.equal(state.designUnsent.value, false)

  // The page loads again while a comment is saving, so its edits are other ones.
  edit(4)
  const late = state.sendMoves(Promise.resolve({ value: { id: "c2" } }))
  state.forgetMoves()
  edit(4)
  await late
  assert.equal(state.designUnsent.value, true)
})

test("closing or sending an oversized image edit keeps the draft and blocks the editor submit", async () => {
  const scope = effectScope()
  scopes.push(scope)
  const images = scope.run(useImagePicks)
  const original = new File(["photo"], "photo.jpg", { type: "image/jpeg" })
  const large = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "edit.jpg", { type: "image/jpeg" })
  images.add([original])
  const pick = images.picks.value[0]
  for (const send of [false, true]) {
    images.files.value = [large]
    await nextTick()
    assert.equal(images.picks.value[0], pick)
    assert.match(images.problem.value, /over 4 MiB/)
    if (send) assert.equal(images.blockEditorSubmit.value, true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(images.blockEditorSubmit.value, false)
  }
})

test("editing the first picture keeps the second picture and its preview in place", () => {
  const scope = effectScope()
  scopes.push(scope)
  const photo = (name) => new File([name], name, { type: "image/png" })
  const images = scope.run(useImagePicks)
  const second = photo("second.png")
  images.add([photo("first.png"), second])
  const retained = images.picks.value[1]
  const edit = photo("edited.png")
  images.files.value = [edit, second]
  assert.equal(images.files.value[0], edit)
  assert.equal(images.picks.value[1], retained)
})

test("failed pins track the restored screenshot until removal or replacement and respect page changes", async () => {
  const { usePinSubmit } = await import("../../app/composables/usePinSubmit.ts")
  const state = viewer("html")
  state.reviewOpen.value = true
  const files = ref([])
  const draft = {
    scope: ref("a"),
    body: ref(""),
    mentions: ref([]),
    images: { files, add: (items) => files.value.push(...items) },
    clear: () => {
      files.value = []
    },
  }
  const { submit } = usePinSubmit({
    draft,
    popover: state.popover,
    page: () => draft.scope.value,
    ready: () => true,
    shown: () => state.shots.at(-1),
    restoreShot: state.attachShot,
    addComment: async () => ({}),
    closed() {},
    fail() {},
  })
  for (const action of ["remove", "replace", "navigate"]) {
    const file = new File([action], "screenshot.png")
    state.receive(area, frame)
    state.attachShot(file)
    await nextTick()
    void submit("", [file])
    if (action === "navigate") draft.scope.value = "b"
    await nextTick()
    if (action === "navigate") {
      assert.equal(state.popover.value, null)
      assert.deepEqual(files.value, [])
      break
    }
    assert.equal(state.shots.at(-1), file)
    assert.equal(state.popover.value.type, "new")
    await nextTick()
    if (action === "remove") state.popover.value = null
    else state.receive(area, frame)
    await nextTick()
    assert.equal(state.shots.at(-1), null)
  }
})

test("an image selection without a screenshot starts an anchored comment", () => {
  const state = viewer()
  state.lightbox.value = { src: "image.png", selector: "#photo", imageKey: "photo" }
  const area = { ox: 0.1, oy: 0.2, ow: 0.3, oh: 0.4 }
  state.pickImage(area, 12, 24)
  assert.equal(state.popover.value.start, true)
  assert.equal(state.popover.value.pending.selector, "#photo")
  assert.equal(state.popover.value.pending.ow, area.ow)
})

test("a zoomed frame image without a screenshot starts its own anchored comment", () => {
  const state = viewer()
  state.reviewOpen.value = true
  state.receive({ ...area, kind: "image", selector: "#photo", imageKey: "photo" }, frame)
  assert.equal(state.popover.value.start, true)
  assert.equal(state.popover.value.pending.imageKey, "photo")
  assert.equal(state.popover.value.pending.ow, area.ow)
})
