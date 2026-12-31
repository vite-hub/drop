import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { effectScope, nextTick, ref, watch } from "vue"
import { useShortcutsHost, useShortcutsPanel } from "../../app/composables/useShortcutsPanel.ts"
import { dropShortcuts, effectivePillKeys, SHORTCUT_GROUPS } from "../../app/utils/shortcuts.ts"

let state, listeners, unmount, scope
beforeEach(() => {
  state = new Map()
  listeners = []
  unmount = []
  scope = effectScope()
  const useState = (key, init) => state.get(key) ?? state.set(key, ref(init())).get(key)
  vi.stubGlobal("Element", vi.fn())
  vi.stubGlobal("watch", watch)
  vi.stubGlobal("useState", useState)
  vi.stubGlobal("useShortcutsOpen", () => useState("shortcuts-open", () => false))
  vi.stubGlobal("useId", () => "viewer")
  vi.stubGlobal("onBeforeUnmount", (run) => unmount.push(run))
  vi.stubGlobal("useEventListener", (_, run) => listeners.push(run))
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

function viewer(start = "chat") {
  const tab = ref(start)
  const available = ref(true)
  scope.run(() =>
    useShortcutsPanel({
      available: () => available.value,
      shown: () => available.value && tab.value === "shortcuts",
      show: async () => (tab.value = "shortcuts"),
      remember: () => {
        const before = tab.value
        return () => (tab.value = before)
      },
    }),
  )
  return { tab, available, open: state.get("shortcuts-open") }
}
const settle = async () => {
  for (let i = 0; i < 4; i++) await nextTick()
}

test("closing the shortcuts goes back to the tab that was open, or hides the panel", async () => {
  for (const before of ["chat", "details", null]) {
    const { tab, open } = viewer(before)
    open.value = true
    await settle()
    assert.equal(tab.value, "shortcuts")
    open.value = false
    await settle()
    assert.equal(tab.value, before)
  }
})

test("Escape closes the shortcuts before anything else sees it", async () => {
  const { tab, open } = viewer("details")
  const press = () => {
    const event = { key: "Escape", target: null, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    listeners[0](event)
    return event.stopPropagation.mock.calls.length
  }
  assert.equal(press(), 0, "Escape is left alone while they are closed")
  open.value = true
  await settle()
  assert.equal(press(), 1)
  await settle()
  assert.equal(tab.value, "details")
})

test("picking another tab leaves it open, and the next ? opens the shortcuts again", async () => {
  const { tab, open } = viewer()
  open.value = true
  await settle()
  tab.value = "details"
  await settle()
  assert.equal(open.value, false)
  assert.equal(tab.value, "details")
  open.value = true
  await settle()
  assert.equal(tab.value, "shortcuts")
})

test("the modal gets the shortcuts back once the drop has no panel", async () => {
  const { available, open, tab } = viewer()
  const host = useShortcutsHost()
  assert.equal(host.value, "viewer")
  open.value = true
  await settle()
  available.value = false
  assert.equal(host.value, null)
  assert.equal(open.value, false, "the modal doesn't open in its place")
  await settle()
  assert.equal(tab.value, "chat")
  open.value = true
  await settle()
  available.value = true
  assert.equal(open.value, false, "acquiring a panel closes the fallback modal")
  unmount.forEach((run) => run())
  assert.equal(host.value, null)
})

test("a drop lists only the keys that work on it, with the reader's own", () => {
  const labels = (groups) => groups.map((group) => [group.title, group.shortcuts.map((item) => item.keys.join(" "))])
  assert.deepEqual(labels(dropShortcuts({ always: true, inbox: true, zen: ["Shift+Z"], mark: undefined })), [
    ["General", ["?", "escape"]],
    ["Inbox", ["j", "k"]],
    ["Page", ["l", "Shift+Z"]],
  ])
  assert.deepEqual(labels(dropShortcuts({ always: true, comments: ["L"] }, ["L"])), [
    ["General", ["?", "escape"]],
    ["Chat", ["L"]],
  ])
  const titles = SHORTCUT_GROUPS.filter((group) => group.shortcuts.some((item) => item.on)).map((group) => group.title)
  assert.deepEqual(titles, ["General", "Inbox", "Chat", "Page"])
})

test("file shortcuts use defaults only when the pill has no matching action", () => {
  for (const id of ["download", "markdown"]) {
    assert.equal(effectivePillKeys([], id, true), true)
    assert.equal(effectivePillKeys([{ id, item: {} }], id, true), undefined)
    assert.deepEqual(effectivePillKeys([{ id, item: { kbds: ["Shift+Y"] } }], id, true), ["Shift+Y"])
  }
})

test("a reassigned Shift+D hides the default download with or without a pill action", () => {
  const actions = [{ id: "download", item: { kbds: ["Shift+D"] } }]
  const owners = new Map([["Shift+D", "comments"]])
  assert.equal(effectivePillKeys(actions, "download", true, owners), false)
  assert.deepEqual(dropShortcuts({ download: true }, [...owners.keys()]), [])
  assert.deepEqual(effectivePillKeys(actions, "download", true, new Map([["Shift+D", "download"]])), ["Shift+D"])
})

test("custom actions appear once even when they replace a built-in shortcut", () => {
  const share = { label: "Share", keys: ["Shift+D"] }
  const groups = dropShortcuts(
    { download: true, comments: ["C"] },
    ["Shift+D", "C"],
    [share, { label: "Comments", keys: ["C"] }],
  )
  assert.deepEqual(
    groups.flatMap((group) => group.shortcuts.map((item) => item.label)),
    ["Comment, or quote the selected text", "Share"],
  )
})
