import { beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"

const policy = { drop: "https://drop.example.com", content: "https://*-drop.example.com" }
let pages: Record<number, string>
let injected: number[]
let granted: Set<number>
let allSites: boolean
let ownComments: Set<number>
let shown: Set<number>

beforeEach(() => {
  pages = {
    1: "https://example.com/a",
    2: "https://drop.example.com/d/abc",
    3: "https://abc123-drop.example.com/",
    9: "https://drop.other.example/d/abc",
  }
  injected = []
  granted = new Set([1, 2, 3, 9])
  ownComments = new Set([9])
  shown = new Set()
  // A tab without a grant refuses scripts, as Chromium and Firefox do.
  vi.spyOn(fakeBrowser.scripting, "executeScript").mockImplementation((async (injection: {
    target: { tabId: number }
    files?: string[]
    func?: () => unknown
    args?: unknown[]
  }) => {
    const { tabId } = injection.target
    if (!granted.has(tabId)) throw new Error("Cannot access contents of the page.")
    if (injection.files) injected.push(tabId)
    if (injection.args) return [{ frameId: 0, result: ownComments.has(tabId) }]
    // The probe for a pill already on the document reads the content script's global.
    if (injection.func?.toString().includes("__dropExtension")) return [{ frameId: 0, result: shown.has(tabId) }]
    return [{ frameId: 0, result: pages[tabId] }]
  }) as never)
  allSites = false
  // SAFETY: the fake types contains() as returning void; the real API resolves to a boolean.
  vi.spyOn(fakeBrowser.permissions, "contains").mockImplementation((async () => allSites) as never)
})

const notDrop = async () => new Response("<html>", { status: 200 })
const down = async () => new Response("", { status: 502 })
const missing = async () => new Response("", { status: 404 })
const outdated = async (url: string | URL | Request) =>
  (url instanceof Request ? url.url : url.toString()).endsWith("/.well-known/oauth-authorization-server")
    ? Response.json({ authorization_endpoint: "https://example.com/authorize" })
    : new Response("", { status: 404 })
const moved = async () => new Response(null, { status: 302, headers: { location: "https://drop.example.com/" } })
const elsewhere = async () =>
  Response.json({ drop: "https://drop.example.com", name: "Example Drop", version: "0.1.0" })

describe("inject", () => {
  test("mounts the review script on a site and remembers the tab", async () => {
    const { inject, openOrigin, REVIEW_SCRIPT } = await import("../lib/injection")
    expect(await inject(1, policy)).toEqual({ ok: true, origin: "https://example.com" })
    expect(fakeBrowser.scripting.executeScript).toHaveBeenLastCalledWith({
      target: { tabId: 1 },
      files: [REVIEW_SCRIPT],
    })
    expect(await openOrigin(1)).toBe("https://example.com")
  })

  test("never on the Drop or its drops' content origins", async () => {
    const { inject } = await import("../lib/injection")
    expect(await inject(2, policy)).toMatchObject({ ok: false, reason: "blocked" })
    expect(await inject(3, policy)).toMatchObject({ ok: false, reason: "blocked" })
    expect(injected).toEqual([])
  })

  test("never on a page with its own comments, such as another Drop or a ViteHub app", async () => {
    const { inject } = await import("../lib/injection")
    expect(await inject(9, policy)).toMatchObject({ ok: false, reason: "blocked" })
    expect(injected).toEqual([])
  })

  test("without a grant, nothing runs", async () => {
    const { inject } = await import("../lib/injection")
    granted.clear()
    expect(await inject(1, policy)).toEqual({ ok: false, reason: "no-grant" })
  })
})

describe("after a load", () => {
  const press = { hand: "press" as const, kept: [] }

  describe("with two tabs", () => {
    beforeEach(() => {
      pages[4] = "https://example.org/b"
      granted.add(4)
    })

    test("opening two tabs together keeps both pills open on reload", async () => {
      const { inject, onTabLoaded } = await import("../lib/injection")
      await Promise.all([inject(1, policy), inject(4, policy)])
      injected = []
      await onTabLoaded(1, { url: pages[1] }, policy, press)
      await onTabLoaded(4, { url: pages[4] }, policy, press)
      expect(injected).toEqual([1, 4])
    })

    test("two kept sites loading together both start folded", async () => {
      const { folded, onTabLoaded } = await import("../lib/injection")
      const kept = { hand: "press" as const, kept: ["https://example.com", "https://example.org"] }
      await Promise.all([
        onTabLoaded(1, { url: pages[1] }, policy, kept),
        onTabLoaded(4, { url: pages[4] }, policy, kept),
      ])
      expect([await folded(1), await folded(4)]).toEqual([true, true])
    })

    test("closing two tabs together forgets both manual choices", async () => {
      const { markClosed, markOpen, onTabLoaded } = await import("../lib/injection")
      await markOpen(1, "https://example.com")
      await markOpen(4, "https://example.org")
      await Promise.all([markClosed(1), markClosed(4)])
      await onTabLoaded(1, { url: pages[1] }, policy, press)
      await onTabLoaded(4, { url: pages[4] }, policy, press)
      expect(injected).toEqual([])
    })
  })

  test("a tab nobody pressed gets nothing, not even a probe", async () => {
    const { onTabLoaded } = await import("../lib/injection")
    expect(await onTabLoaded(1, { url: "https://example.com/a" }, policy, press)).toBeUndefined()
    expect(await onTabLoaded(1, {}, policy, press)).toBeUndefined()
    expect(fakeBrowser.scripting.executeScript).not.toHaveBeenCalled()
  })

  test("an open pill comes back while the grant holds, and closes when it's gone", async () => {
    const { inject, onTabLoaded, openOrigin } = await import("../lib/injection")
    await inject(1, policy)
    expect(await onTabLoaded(1, {}, policy, press)).toMatchObject({ ok: true })
    granted.delete(1)
    expect(await onTabLoaded(1, {}, policy, press)).toBeUndefined()
    expect(await openOrigin(1)).toBeUndefined()
  })

  test("a kept site matches its exact origin", async () => {
    const { onTabLoaded } = await import("../lib/injection")
    const kept = { hand: "press" as const, kept: ["https://example.com"] }
    expect(await onTabLoaded(1, { url: "http://example.com/a" }, policy, kept)).toBeUndefined()
    expect(await onTabLoaded(1, { url: "https://example.com:8443/a" }, policy, kept)).toBeUndefined()
    expect(await onTabLoaded(1, { url: "https://example.com/b" }, policy, kept)).toMatchObject({ ok: true })
  })

  test("on every page only while the permission is held, with or without notes", async () => {
    const { onTabLoaded } = await import("../lib/injection")
    const everywhere = { hand: "everywhere" as const, kept: [] }
    expect(await onTabLoaded(1, { url: "https://example.com/a" }, policy, everywhere)).toBeUndefined()
    allSites = true
    expect(await onTabLoaded(1, { url: "https://example.com/a" }, policy, everywhere)).toMatchObject({
      ok: true,
    })
    pages[4] = "https://example.org/a"
    granted.add(4)
    expect(await onTabLoaded(4, { url: pages[4] }, policy, everywhere)).toMatchObject({ ok: true })
    expect(injected).toEqual([1, 4])
  })

  test("a kept-site mount does not follow a tab across ports or survive disabling the setting", async () => {
    const { inject, onTabLoaded, openOrigin } = await import("../lib/injection")
    const kept = { hand: "press" as const, kept: ["https://example.com"] }
    expect(await onTabLoaded(1, { url: pages[1] }, policy, kept)).toMatchObject({ ok: true })
    expect(await openOrigin(1)).toBeUndefined()
    expect(await onTabLoaded(1, { url: pages[1] }, policy, press)).toBeUndefined()
    await inject(1, policy)
    pages[1] = "https://example.com:8443/"
    expect(await onTabLoaded(1, { url: pages[1] }, policy, kept)).toBeUndefined()
    expect(await openOrigin(1)).toBeUndefined()
  })

  test("a hand that shows by itself starts folded; a press opens it, and a reload keeps what the tab had", async () => {
    const { folded, inject, markClosed, onTabLoaded } = await import("../lib/injection")
    const kept = { hand: "press" as const, kept: ["https://example.com"] }
    await onTabLoaded(1, { url: "https://example.com/a" }, policy, kept)
    expect(await folded(1)).toBe(true)
    await onTabLoaded(1, { url: "https://example.com/b" }, policy, kept)
    expect(await folded(1)).toBe(true)
    await inject(1, policy, false)
    expect(await folded(1)).toBe(false)
    await onTabLoaded(1, { url: "https://example.com/c" }, policy, kept)
    expect(await folded(1)).toBe(false)
    await markClosed(1)
    await onTabLoaded(1, { url: "https://example.com/d" }, policy, kept)
    expect(await folded(1)).toBe(true)
  })

  test("a route change in a single-page app leaves the pill on the document as it is", async () => {
    const { inject, onTabLoaded } = await import("../lib/injection")
    await inject(1, policy)
    shown.add(1)
    injected = []
    expect(await onTabLoaded(1, { url: "https://example.com/b" }, policy, press)).toBeUndefined()
    expect(injected).toEqual([])
  })
})

describe("deployment", () => {
  test("addresses and patterns", async () => {
    const { normalizeDrop, originPattern, matchesContentOrigin } = await import("../lib/deployment")
    expect(normalizeDrop("drop.example.com/some/path")).toBe("https://drop.example.com")
    expect(normalizeDrop("http://drop.example.com")).toBeUndefined()
    expect(normalizeDrop("http://localhost:3000")).toBe("http://localhost:3000")
    expect(normalizeDrop("https://user:pass@drop.example.com")).toBeUndefined()
    expect(originPattern("http://localhost:3000")).toBe("http://localhost/*")
    expect(matchesContentOrigin("https://abc-drop.example.com", "https://*-drop.example.com")).toBe(true)
    expect(matchesContentOrigin("https://a.b-drop.example.com", "https://*-drop.example.com")).toBe(false)
    expect(matchesContentOrigin("https://drop.example.com", "https://*-drop.example.com")).toBe(false)
  })

  test("the hello check says what's wrong", async () => {
    const { checkDrop } = await import("../lib/deployment")
    const { createFakeDrop } = await import("./fake-drop")
    const fake = createFakeDrop()
    expect(await checkDrop("drop.example.com", fake.fetch)).toEqual({
      ok: true,
      drop: "https://drop.example.com",
      name: "Example Drop",
      version: "0.1.0",
      content: "https://*-drop.example.com",
    })
    expect(await checkDrop("not a url", fake.fetch)).toEqual({ ok: false, error: "invalid-address" })
    expect(await checkDrop("https://elsewhere.example.com", fake.fetch)).toEqual({ ok: false, error: "unreachable" })
    expect(await checkDrop("https://example.com", notDrop)).toEqual({ ok: false, error: "not-a-drop" })
    expect(await checkDrop("https://example.com", down)).toEqual({ ok: false, error: "server-error", status: 502 })
    expect(await checkDrop("https://example.com", missing)).toEqual({ ok: false, error: "not-a-drop", status: 404 })
    expect(await checkDrop("https://example.com", outdated)).toEqual({ ok: false, error: "outdated" })
    expect(await checkDrop("https://example.com", moved)).toEqual({ ok: false, error: "redirects" })
    expect(await checkDrop("https://acme.example.com", fake.fetch)).toEqual({ ok: false, error: "unreachable" })
    expect(await checkDrop("https://acme.example.com", elsewhere)).toEqual({
      ok: false,
      error: "elsewhere",
      drop: "https://drop.example.com",
    })
  })
})
