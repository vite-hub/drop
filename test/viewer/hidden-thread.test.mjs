import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { computed, effectScope, nextTick, onScopeDispose, reactive, ref, shallowRef, watch } from "vue"
import { createCommentVisibility } from "vite-hub/ui"
import { test, vi } from "vite-plus/test"
import { transpileModule } from "typescript"

// Execute the actual viewer handlers with Vue's reactive state, without Nuxt services.
const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const hide = source.match(/function hideComments\([^)]*\) \{[\s\S]*?\n\}/)[0]
const close = source.match(/function closeComments\(\) \{[\s\S]*?\n\}/)[0]
const show = transpileModule(
  ["showPanel", "showComments"]
    .map((name) => source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0])
    .join("\n"),
  {},
).outputText
const toggleArea = source.match(/function toggleCommentArea\(\) \{[\s\S]*?\n\}/)[0]
const annotationSource = readFileSync(new URL("../../app/composables/useViewerAnnotations.ts", import.meta.url), "utf8")
const select = transpileModule(
  annotationSource.match(/function commentOnSelection\([\s\S]*?\n  \}\n\n  function commentOn\([\s\S]*?\n  \}/)[0],
  {},
).outputText
const shown = transpileModule(
  source.match(/const visibility = createCommentVisibility\([\s\S]*?\nconst showSent = .*\n/)[0],
  {},
).outputText
const frameKeys = transpileModule(
  source.match(/function frameShortcut\([\s\S]*?\n\}/)[0] +
    "\n" +
    annotationSource.match(/function pressed\([\s\S]*?\n  \}/)[0],
  {},
).outputText
const build = new Function(
  "ref",
  "reactive",
  "computed",
  "shallowRef",
  "watch",
  "nextTick",
  "onScopeDispose",
  "createCommentVisibility",
  `
  const commentsOpen = ref(true), reviewOpen = ref(false), popover = ref({ type: 'thread', id: 'area' })
  const overlays = reactive({ pins: false }), tool = ref('comment'), selection = ref(null)
  const commenting = ref(true), panelTab = ref('comments'), chatOpened = ref(false)
  const annotations = { beginFocus() {} }, reviewDock = ref(null), pageTab = ref(null)
  const hasComments = ref(true), editing = ref(false), shareOpen = ref(false), detailsPop = ref(null)
  const canMarkArea = ref(true), canUseCommentMode = ref(false), trashed = ref(false), commentMode = ref(false)
  const inChat = (tab) => tab === 'chat' || tab.startsWith('thread:')
  const threadTab = computed(() => panelTab.value.startsWith('thread:') ? panelTab.value.slice(7) : undefined)
  const threadShown = threadTab, comments = ref([{ id: "other", n: 2 }])
  const docked = ref(false), chatShown = computed(() => commentsOpen.value && inChat(panelTab.value))
  const chatBeside = chatShown, chatRef = ref(null)
  const marking = computed(() => tool.value === "mark"), dropShot = () => {}, restoreToolFocus = () => {}
  ${source.match(/watch\(commentMode, \(on\) => \{[\s\S]*?\n\}\)/)[0]}
  const listShown = computed(() => commentsOpen.value && panelTab.value === "comments")
  const canvasShown = ref(false), pickMode = computed(() => marking.value && "draw")
  const Element = class {}, recovery = { open: ref(false) }, lightbox = ref(null)
  const inPhoneQuestion = () => false, fromWidget = inPhoneQuestion, inLayer = inPhoneQuestion, leaveZen = inPhoneQuestion
  const closeChanges = () => {}
  annotations.dismiss = () => { tool.value = "browse" }
  ${source.match(/function stopPicking\(\) \{[\s\S]*?\n\}/)[0]}
  const browse = ${source.match(/  v: (\(\) => \{[\s\S]*?\n  \}),/)[1]}
  const escape = ${source.match(/onKeyStroke\("Escape", (\(event\) => \{[\s\S]*?\n\})\)/)[1]}
  const isApp = ref(false), draftMode = ref(false), folderKey = () => false
  const options = { reviewOpen: listShown }, dismiss = annotations.dismiss, beginFocus = annotations.beginFocus
  ${frameKeys}
  function frameEscape() {
    const message = isApp.value ? { type: "key", key: "Escape" } : { type: "key", key: "Escape", tool: tool.value }
    if (!frameShortcut(message.key, message.tool)) pressed(message.key, message.tool)
  }
  const finishTyping = async () => true, chatPick = computed(() => popover.value?.type === "new")
  const annotationsEnabled = ref(true), chatAvailable = ref(true)
  const showChat = () => showPanel("chat")
  ${source.match(/const selectionBarShown = computed\([\s\S]*?\n\)/)[0]}
  ${source.match(/async function commentOnPage\(\) \{[\s\S]*?\n\}/)[0]}
  let listBefore = false
  ${source.match(/^watch\(\n  threadTab,[\s\S]*?\n\)/m)[0]}
  ${source.match(/async function toggleAllComments\(\) \{[\s\S]*?\n\}/)[0]}
  ${source.match(/function toggleComments\(\) \{[\s\S]*?\n\}/)[0]}
  ${source.match(/function escapeEditor\(\) \{[\s\S]*?\n\}/)[0]}
  ${hide}
  ${close}
  ${show}
  ${toggleArea}
  ${select}
  ${shown}
  return { escapeEditor, threadTab, activeComment, selectionBarShown, commentOnPage, isApp, frameEscape, toggleAllComments, listShown, browse, escape, showPanel, commentMode, tool, commentsOpen, reviewOpen, popover, showSent, overlays, shownWhileHidden, closeComments, showComments, selection, commentOnSelection, toggleCommentArea }
`,
)
const setup = () =>
  effectScope().run(() =>
    build(ref, reactive, computed, shallowRef, watch, nextTick, onScopeDispose, createCommentVisibility),
  )

test("selected text can replace a Chat pick and a whole-page comment clears it", async () => {
  const state = setup()
  state.showPanel("chat")
  state.popover.value = { type: "new", pending: { kind: "area" } }
  state.selection.value = { quote: "new words", rect: { left: 1, bottom: 2 } }
  assert.equal(state.selectionBarShown.value, true)
  state.commentOnSelection()
  assert.equal(state.popover.value.pending.quote, "new words")
  await state.commentOnPage()
  assert.equal(state.popover.value, null)
})

test("Browse closes All comments and preserves pending Chat picks", () => {
  const state = setup()
  state.popover.value = null
  state.browse()
  assert.equal(state.commentsOpen.value, false)
  assert.equal(state.tool.value, "browse")
  state.showPanel("chat")
  state.popover.value = { type: "new" }
  state.browse()
  assert.equal(state.commentsOpen.value, true)
  assert.equal(state.popover.value.type, "new")
})

test("All comments from the menu keeps the Chat attachment", async () => {
  const state = setup()
  state.showPanel("chat")
  state.popover.value = { type: "new" }
  const pick = state.popover.value
  await state.toggleAllComments()
  assert.equal(state.listShown.value, true)
  assert.equal(state.popover.value, pick)
  state.escape({})
  assert.equal(state.commentsOpen.value, false)
  state.showPanel("chat")
  assert.equal(state.popover.value, pick)
})

test("leaving a thread drops its attachment instead of handing it to Chat", () => {
  for (const leave of [(state) => state.closeComments(), (state) => state.showPanel("details")]) {
    const state = setup()
    state.showPanel("thread:area")
    state.popover.value = { type: "new" }
    leave(state)
    assert.equal(state.popover.value, null)
  }
  const state = setup()
  state.showPanel("thread:area")
  state.popover.value = { type: "new", start: true }
  state.showPanel("chat")
  assert.equal(state.popover.value.start, true)
})

for (const kind of ["document", "app"]) {
  test(`${kind} frame Escape closes Details and preserves the Chat attachment`, () => {
    const state = setup()
    state.isApp.value = kind === "app"
    state.showPanel("chat")
    state.popover.value = { type: "new" }
    const pick = state.popover.value
    state.showPanel("details")
    state.frameEscape()
    assert.equal(state.commentsOpen.value, false)
    state.showPanel("chat")
    assert.equal(state.popover.value, pick)
  })

  test(`${kind} Escape closes another tab without ending a drawing`, () => {
    for (const tab of ["details", "comments"]) {
      const state = setup()
      state.isApp.value = kind === "app"
      state.popover.value = null
      state.showPanel("chat")
      state.tool.value = "mark"
      state.showPanel(tab)
      state.frameEscape()
      assert.equal(state.commentsOpen.value, false)
      assert.equal(state.tool.value, "mark")
    }
  })
}
test("switching tabs and closing the panel keeps the drawing active when Chat reopens", () => {
  const state = setup()
  state.showPanel("chat")
  state.tool.value = "mark"
  state.showPanel("details")
  assert.equal(state.tool.value, "mark")
  state.popover.value = null
  state.escape({})
  assert.equal(state.commentsOpen.value, false)
  state.showPanel("chat")
  assert.equal(state.tool.value, "mark")
})

test("leaving desktop Chat exits Box without closing the selected tab", async () => {
  const state = setup()
  state.showPanel("chat")
  state.commentMode.value = true
  await nextTick()
  state.showPanel("activity")
  await nextTick()
  assert.equal(state.commentMode.value, false)
  assert.equal(state.commentsOpen.value, true)
  state.closeComments()
  assert.equal(state.commentMode.value, false)
})

test("the live-site area shortcut reports success only when it opens comments", () => {
  const state = setup()
  state.closeComments()
  state.reviewOpen.value = true
  assert.equal(state.toggleCommentArea(), true)
  assert.equal(state.reviewOpen.value, false)
  assert.equal(state.commentsOpen.value, true)
  assert.ok(!state.toggleCommentArea())
  state.closeComments()
  assert.equal(state.toggleCommentArea(), true)
})

test("closing comments ends a thread reveal without changing the eye or a sent comment's exception", async () => {
  vi.useFakeTimers()
  try {
    const state = setup()
    assert.deepEqual(state.shownWhileHidden.value, ["area"])
    state.showSent("just-sent")
    state.closeComments()
    await nextTick()
    assert.equal(state.commentsOpen.value, false)
    assert.equal(state.popover.value, null)
    assert.equal(state.overlays.pins, false)
    assert.deepEqual(state.shownWhileHidden.value, ["just-sent"])
    state.commentsOpen.value = true
    await nextTick()
    assert.equal(state.popover.value, null)
    // ViteHub's model keeps a comment just sent for 2.5 s, then lets it go.
    vi.advanceTimersByTime(2500)
    assert.deepEqual(state.shownWhileHidden.value, [])
  } finally {
    vi.useRealTimers()
  }
})

test("a retained popover cannot reveal a thread while the dock is dismissed", async () => {
  const state = setup()
  state.commentsOpen.value = false
  await nextTick()
  assert.deepEqual(state.shownWhileHidden.value, [])
})

test("collapsing and reopening comments retains the pending anchor and edited suggestion", () => {
  const state = setup()
  state.selection.value = {
    selector: "main > article > p",
    quote: "twelve pigeons",
    label: "p",
    rect: { left: 20, bottom: 100 },
  }
  state.commentOnSelection(true)
  const pending = state.popover.value.pending
  pending.suggestion = "sixteen pigeons"
  state.closeComments()
  assert.equal(state.commentsOpen.value, false)
  assert.equal(state.overlays.pins, false)
  state.showComments()
  assert.equal(state.popover.value.type, "new")
  assert.equal(state.popover.value.pending, pending)
  assert.equal(state.popover.value.pending.suggestion, "sixteen pigeons")
  assert.equal(state.popover.value.pending.selector, "main > article > p")
  assert.equal(state.popover.value.pending.quote, "twelve pigeons")
})

test("a sent pin comment leaves focus alone, so Comments' tooltip doesn't open over the next one", async () => {
  const watcher = source.match(/watch\(floating, \(open, was\) => \{[\s\S]*?\n\}\)/)[0]
  const focused = []
  const state = effectScope().run(() =>
    new Function(
      "ref",
      "watch",
      "nextTick",
      "focused",
      `
      const commentsOpen = ref(true), popover = ref({ type: 'new' }), floating = ref(true), tool = ref('comment')
      const selection = ref(null), annotations = { beginFocus() {} }, hasComments = ref(true)
      const chatBeside = ref(false), marking = ref(false)
      const reviewDock = ref({ focusTrigger: () => focused.push('Comments') })
      let listBefore = false
      const threadTab = ref(undefined), panelTab = ref("comments")
      ${hide}
      ${close}
      ${watcher}
      return { commentsOpen, popover, floating }
    `,
    )(ref, watch, nextTick, focused),
  )
  state.popover.value = null
  state.floating.value = false
  await nextTick()
  await nextTick() // Flush any focus callback scheduled by the watcher.
  assert.equal(state.commentsOpen.value, false)
  assert.deepEqual(focused, [])
})

test("Escape returns focus from the floating composer without stealing focus elsewhere", async () => {
  const body = {},
    textarea = {},
    other = {}
  const document = { body, activeElement: textarea }
  const restore = vi.fn()
  const escape = new Function(
    "ref",
    "nextTick",
    "document",
    "Element",
    "restoreToolFocus",
    `
    const popover = ref({ type: 'new' }), floatRef = ref({ contains: (element) => element === textarea })
    const textarea = document.activeElement
    const chatPick = ref(false)
    const editing = ref(false), shareOpen = ref(false), lightbox = ref(false), detailsPop = ref(false)
    const recovery = { open: ref(false) }
    const inPhoneQuestion = () => false, fromWidget = () => false, inLayer = () => false, leaveZen = () => false
    const closeChanges = () => {}, annotations = { dismiss() {} }
    let escape
    const onKeyStroke = (key, handler) => { if (key === 'Escape') escape = handler }
    ${source.match(/async function dismissPopover\([^)]*\) \{[\s\S]*?\n\}/)?.[0] ?? ""}
    ${source.match(/onKeyStroke\("Escape", \(event\) => \{[\s\S]*?\n\}\)/)[0]}
    return { press: () => escape({}), popover, recovery }
    `,
  )(ref, nextTick, document, Object, restore)

  escape.recovery.open.value = true
  escape.press()
  assert.equal(escape.popover.value.type, "new")
  escape.recovery.open.value = false
  escape.press()
  assert.equal(escape.popover.value, null)
  document.activeElement = body
  await nextTick()
  assert.equal(restore.mock.calls.length, 1)

  for (const active of [textarea, other]) {
    escape.popover.value = { type: "new" }
    document.activeElement = active
    escape.press()
    document.activeElement = other
    await nextTick()
    assert.equal(restore.mock.calls.length, 1)
  }
})

test("a commentable folder has no Page tab or composer", () => {
  const availability = new Function(
    "ref",
    "computed",
    `
    const drop = ref({ kind: 'folder', canComment: true })
    const site = undefined
    const annotationsEnabled = ref(true), editing = ref(false), lightbox = ref(false), shownVersion = ref(false)
    ${source.match(/const hasComments = computed\(.*\)/)[0]}
    ${source.match(/const canCommentOnPage = computed\([\s\S]*?\n\)/)[0]}
    ${source.match(/const pageTabShown = computed\([\s\S]*?\n\)/)[0]}
    return { drop, canCommentOnPage, pageTabShown }
    `,
  )(ref, computed)
  assert.equal(availability.pageTabShown.value, false)
  assert.equal(availability.canCommentOnPage.value, false)
  availability.drop.value.kind = "markdown"
  assert.equal(availability.pageTabShown.value, true)
  assert.equal(availability.canCommentOnPage.value, true)
})

test("a failed thread reply restores its attachment only on the page it came from", async () => {
  const reply = transpileModule(source.match(/async function replyInThread\([\s\S]*?\n\}/)[0], {}).outputText
  for (const moved of [false, true]) {
    const open = { type: "new", pending: { kind: "area" } }
    const popover = ref(open)
    const page = ref("/")
    const attachShot = vi.fn()
    const replyInThread = new Function(
      "popover",
      "page",
      "annotations",
      "sendToThread",
      `const MAX_COMMENT_IMAGES = 4, threadTab = { value: "a" }, draftScope = { value: undefined }, autoShot = { value: null }
      const send = () => {}, changeLines = () => "", markedScreenshot = async () => null
      ${reply}
      return replyInThread`,
    )(popover, page, { shotFor: async () => new File(["shot"], "shot.webp"), attachShot }, async () => {
      if (moved) page.value = "/other"
      return { error: "offline" }
    })
    await replyInThread("a", "Move this", [], [])
    assert.deepEqual(popover.value, moved ? null : open)
    assert.equal(attachShot.mock.calls.length, moved ? 0 : 1)
  }
})

test("switching to a thread tab selects its comment and keeps its hidden pin visible", async () => {
  const state = setup()
  state.popover.value = null
  state.showPanel("thread:other")
  await nextTick()
  assert.equal(state.activeComment.value.n, 2)
  assert.deepEqual(state.shownWhileHidden.value, ["other"])
  state.showPanel("chat")
  await nextTick()
  assert.equal(state.activeComment.value, undefined)
  assert.deepEqual(state.shownWhileHidden.value, [])
})

test("picked replies validate the entire message and leave screenshot restoration to the pick", async () => {
  const reply = transpileModule(source.match(/async function replyInThread\([\s\S]*?\n\}/)[0], {}).outputText
  const shot = new File(["shot"], "shot.webp")
  const popover = ref({ type: "new", frameShot: true, pending: { quote: "Selected text" } })
  const attachShot = vi.fn()
  const sendToThread = vi.fn(async () => {
    threadTab.value = "b"
    return { error: "offline" }
  })
  const threadTab = ref("a")
  const deliver = new Function(
    "popover",
    "threadTab",
    "autoShot",
    "annotations",
    "sendToThread",
    `const page = {}, draftScope = {}, send = () => {}, changeLines = () => ""
    ${reply}
    return replyInThread`,
  )(popover, threadTab, shallowRef(shot), { attachShot }, sendToThread)
  const long = await deliver("a", "x".repeat(4000), [shot], [])
  assert.match(long.error, /4,000/)
  assert.equal(sendToThread.mock.calls.length, 0)
  assert.equal(attachShot.mock.calls.length, 1)
  const failed = await deliver("a", "Short", [shot], [])
  assert.equal(failed.automaticShot, shot)
  assert.equal(attachShot.mock.calls.length, 1)
  assert.equal(popover.value, null)
})

test("Escape in the editor dismisses the thread as a reply target", () => {
  const state = setup()
  state.popover.value = null
  state.showPanel("thread:other")
  assert.equal(state.threadTab.value, "other")
  state.escapeEditor()
  assert.equal(state.commentsOpen.value, false)
  assert.equal(state.threadTab.value, undefined)
})
