import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { defineShortcuts } from "../../app/composables/useWorkspace.ts"

afterEach(() => vi.unstubAllGlobals())

function shortcutHarness(mac) {
  const document = {}
  class Element {
    constructor({ editable = false, inControl = false, root = document } = {}) {
      this.isContentEditable = editable
      this.inControl = inControl
      this.root = root
    }
    closest() {
      return this.inControl
    }
    getRootNode() {
      return this.root
    }
  }
  let dispatch
  vi.stubGlobal("document", document)
  vi.stubGlobal("HTMLElement", Element)
  vi.stubGlobal("usesCommandKey", () => mac)
  vi.stubGlobal("onKeyStroke", (handler) => (dispatch = handler))
  let searchOpen = false
  const slash = vi.fn()
  const sidebar = vi.fn()
  defineShortcuts({ meta_k: () => (searchOpen = !searchOpen), "/": slash, meta_b: sidebar })

  function press(key, target, modifiers = {}) {
    const event = {
      key,
      ...modifiers,
      composedPath: () => [target],
      preventDefault() {
        this.defaultPrevented = true
      },
    }
    dispatch(event)
    return !!event.defaultPrevented
  }

  return { Element, press, searchOpen: () => searchOpen, slash, sidebar }
}

test.each([false, true])("the platform Search shortcut works in editable controls (mac: %s)", (mac) => {
  const { Element, press, searchOpen } = shortcutHarness(mac)
  const mod = mac ? { metaKey: true } : { ctrlKey: true }
  const otherMod = mac ? { ctrlKey: true } : { metaKey: true }
  const editor = new Element({ editable: true })
  const paletteInput = new Element({ inControl: true })
  assert.equal(press("k", editor, otherMod), false)
  assert.equal(press("k", editor, mod), true)
  assert.equal(searchOpen(), true)
  assert.equal(press("k", paletteInput, mod), true)
  assert.equal(searchOpen(), false)
})

test("other shortcuts still respect controls, and Search ignores shadow roots", () => {
  const { Element, press, searchOpen, slash, sidebar } = shortcutHarness(false)
  const editor = new Element({ editable: true })
  const overlay = new Element({ inControl: true })
  const widget = new Element({ root: {} })
  assert.equal(press("/", editor), false)
  assert.equal(press("/", overlay), false)
  assert.equal(press("b", editor, { ctrlKey: true }), false)
  assert.equal(press("k", widget, { ctrlKey: true }), false)
  assert.equal(searchOpen(), false)
  assert.equal(sidebar.mock.calls.length, 0)
  assert.equal(press("/", new Element()), true)
  assert.equal(slash.mock.calls.length, 1)
})
