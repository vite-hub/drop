import assert from "node:assert/strict"
import { saveTabs, storedTabs } from "../../app/lib/app-tabs-storage.client.ts"
import { test, vi } from "vite-plus/test"
import { launchPage, removeTab, tabAfterClosing, tabBeside, visitPage } from "../../app/utils/app-tabs.ts"

const tab = (id, path = `/d/${id}/doc`) => ({ id, path, title: id })
const three = (active = "b") => ({ tabs: [tab("a"), tab("b"), tab("c")], active })
const paths = (state) => state.tabs.map((item) => item.path)

test("the first page opens the first tab, and later pages stay in it", () => {
  const first = visitPage({ tabs: [], active: "" }, "/drops")
  assert.deepEqual(paths(first), ["/drops"])
  assert.equal(first.active, first.tabs[0].id)
  const second = visitPage(first, "/d/x/doc")
  assert.deepEqual(paths(second), ["/d/x/doc"])
  assert.equal(second.active, first.active)
})

test("Back to a page of another tab returns to that tab, and a closed tab's page opens in the active one", () => {
  const back = visitPage(three(), "/inbox", "a")
  assert.equal(back.active, "a")
  assert.deepEqual(paths(back), ["/inbox", "/d/b/doc", "/d/c/doc"])
  const closed = visitPage(three(), "/inbox", "gone")
  assert.equal(closed.active, "b")
  assert.deepEqual(paths(closed), ["/d/a/doc", "/inbox", "/d/c/doc"])
})

test("a tab becomes active when its page lands, and the one it replaces closes then", () => {
  const opening = { ...three(), next: { id: "c", path: "/d/c/doc", closing: "b" } }
  const landed = visitPage(opening, "/d/c/doc")
  assert.deepEqual(landed, { tabs: [tab("a"), tab("c")], active: "c" })
  // Another page won the race: it belongs to the tab still open, and nothing closes.
  const other = visitPage(opening, "/inbox")
  assert.equal(other.active, "b")
  assert.deepEqual(paths(other), ["/d/a/doc", "/inbox", "/d/c/doc"])
})

test("a link from outside gets its own tab and leaves the others as they were", () => {
  const launched = launchPage(three(), "/d/new/doc")
  assert.deepEqual(paths(launched), ["/d/a/doc", "/d/b/doc", "/d/c/doc", "/d/new/doc"])
  assert.equal(launched.active, launched.tabs[3].id)
})

test("a link to a drop already open goes to its tab, at the place the link names", () => {
  const launched = launchPage(three(), "/d/a/renamed?comment=1")
  assert.equal(launched.active, "a")
  assert.deepEqual(paths(launched), ["/d/a/renamed?comment=1", "/d/b/doc", "/d/c/doc"])
  const listed = { tabs: [tab("a", "/drops/a"), tab("b")], active: "b" }
  assert.equal(launchPage(listed, "/d/a/doc").active, "a", "the drops list opens a drop at its other address")
  assert.equal(launchPage(three(), "/d/a/doc?v=2").tabs.length, 4, "another version is another page")
})

test("closing goes to the next tab, or the one before the last, and moving wraps around", () => {
  assert.equal(tabAfterClosing(three(), "b").id, "c")
  assert.equal(tabAfterClosing(three(), "c").id, "b")
  assert.equal(tabBeside(three("c"), 1).id, "a")
  assert.equal(tabBeside(three("a"), -1).id, "c")
  assert.deepEqual(paths(removeTab(three(), "a")), ["/d/b/doc", "/d/c/doc"])
})

test("only the same account can restore a window and a mismatch clears the old snapshot", () => {
  const values = new Map()
  vi.stubGlobal("sessionStorage", {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  })
  try {
    for (const account of ["", "other"]) {
      saveTabs("owner", three())
      assert.deepEqual(storedTabs("owner").tabs, three().tabs)
      assert.deepEqual(storedTabs(account).tabs, [])
      assert.deepEqual(storedTabs("owner").tabs, [])
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
