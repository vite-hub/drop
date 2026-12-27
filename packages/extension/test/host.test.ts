import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import type { ReviewHostRequest } from "../../../shared/review-host"
import type { Binding } from "../lib/host"
import { createFakeDrop, DROP, linkTo, type FakeDrop } from "./fake-drop"

let drop: FakeDrop

beforeEach(async () => {
  drop = createFakeDrop()
  vi.stubGlobal("fetch", drop.fetch)
  await fakeBrowser.storage.local.set({ drop: DROP })
})
afterEach(() => vi.unstubAllGlobals())

const site = "https://example.com"
const review = { id: "review-1", name: "Acme launch", access: "Team" }
const from = { url: new URL(site), origin: site, tabId: 7, windowId: 1 }

type Fields<T> = T extends unknown ? Omit<T, "v" | "target"> & { target?: string } : never

async function ask(request: Fields<ReviewHostRequest>, binding?: Binding) {
  const { host } = await import("../lib/host")
  const { linked } = await import("../lib/oauth")
  // SAFETY: the test adds the version and default target that every request carries.
  return host(
    { v: 1, target: "notes", ...request } as ReviewHostRequest,
    from,
    binding ?? { drop: DROP, connection: (await linked())?.id ?? null },
  )
}

const sent = () => drop.requests.length

test.each(["upload", "list", "refresh"] as const)("disconnect after the Drop handles %s", async (kind) => {
  await linkTo(drop)
  const { unlink } = await import("../lib/oauth")
  const { reviewSession } = await import("../lib/notes")
  await reviewSession(site, "notes", { create: true })
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const response = await drop.fetch(url, init)
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url
    if (href.startsWith(`${DROP}/api/review/comments`)) await unlink({ revoke: false })
    return response
  })

  if (kind === "upload") {
    await expect(
      ask({
        type: "upload",
        path: "/api/review/comments",
        files: [],
        data: { body: "Saved once", page: "/" },
      }),
    ).resolves.toMatchObject({ status: 200, text: expect.stringContaining('"n":1') })
    expect([...drop.threads.values()].flat()).toHaveLength(1)
  } else {
    await expect(
      ask({ type: "list", page: "/", ...(kind === "refresh" ? { refresh: true } : {}) }),
    ).resolves.toMatchObject({ status: 401 })
  }
})

describe("before linking", () => {
  test("the pill starts with private notes and asks nothing of the Drop", async () => {
    const { start } = await import("../lib/host")
    expect(await start(site, { drop: DROP })).toEqual({
      drop: DROP,
      connection: null,
      targets: [{ id: "notes", name: "My notes", access: "Private" }],
    })
    expect(await ask({ type: "session" })).toBeNull()
    expect(sent()).toBe(0)
  })

  test("connecting opens the welcome page instead", async () => {
    const create = vi.spyOn(fakeBrowser.tabs, "create")
    await expect(ask({ type: "connect", origin: site })).rejects.toThrow(
      "Connect to Drop in the tab that opened, then press Send again.",
    )
    expect(create).toHaveBeenCalledWith({ url: expect.stringMatching(/\/welcome\.html\?back=7$/) })
  })

  test("Drop's own pages and its content origin are refused", async () => {
    const { start } = await import("../lib/host")
    expect(await start(DROP, { drop: DROP })).toEqual({ blocked: true })
    expect(await start("https://abc-drop.example.com", { drop: DROP, content: "https://*-drop.example.com" })).toEqual({
      blocked: true,
    })
  })
})

describe("linked", () => {
  beforeEach(async () => {
    await linkTo(drop)
    drop.requests.length = 0
  })

  test("a site with neither notes nor a review costs one index request, then none", async () => {
    const { start } = await import("../lib/host")
    expect(await start(site, { drop: DROP })).toMatchObject({ targets: [{ id: "notes" }] })
    expect(await start(site, { drop: DROP })).not.toHaveProperty("wholePageComments")
    expect(await ask({ type: "session" })).toBeNull()
    expect(await ask({ type: "presence" })).toMatchObject({ status: 404 })
    expect(drop.requests.map((r) => new URL(r.url).pathname)).toEqual(["/api/review/notes/index"])
  })

  test("the server can enable whole-page comments before the first private note", async () => {
    drop.options.wholePageComments = true
    const { start } = await import("../lib/host")
    expect(await start(site, { drop: DROP })).toMatchObject({
      targets: [{ id: "notes" }],
      wholePageComments: true,
    })
  })

  test("a site review comes first unless the user previously chose private notes", async () => {
    drop.reviews.set(site, [review])
    const { start } = await import("../lib/host")
    expect(await start(site, { drop: DROP })).toEqual({
      drop: DROP,
      connection: expect.any(String),
      targets: [review, { id: "notes", name: "My notes", access: "Private" }],
    })
    await ask({ type: "connect", origin: site, target: review.id })
    expect(await ask({ type: "session", target: review.id })).toMatchObject({ title: "Acme launch" })
    expect(await start(site, { drop: DROP })).not.toHaveProperty("target")
    await fakeBrowser.storage.local.set({ picked: { [site]: "notes" } })
    expect(await start(site, { drop: DROP })).toMatchObject({ target: "notes" })
  })

  test("shown by itself the hand starts folded", async () => {
    const { start } = await import("../lib/host")
    expect(await start(site, { drop: DROP }, { collapsed: true })).toMatchObject({ collapsed: true })
  })

  test("tabs share overlapping index reads and retry after a dropped request", async () => {
    const { start } = await import("../lib/host")
    const { siteIndex } = await import("../lib/notes")
    drop.options.wholePageComments = true
    const index = await siteIndex()
    const key = `index:${index!.connection}`
    await fakeBrowser.storage.session.set({ [key]: { ...index, at: 0 } })
    const get = vi.spyOn(fakeBrowser.storage.session, "get")
    const offline = vi.fn(() => Promise.reject(new TypeError("offline")))
    vi.stubGlobal("fetch", offline)
    const tabs = await Promise.all(Array.from({ length: 8 }, () => start(site, { drop: DROP })))
    expect(tabs).toEqual(Array(8).fill(expect.objectContaining({ wholePageComments: true })))
    expect(offline).toHaveBeenCalledOnce()
    expect(get.mock.calls.filter(([name]) => name === key)).toHaveLength(2)
    get.mockRestore()

    vi.stubGlobal("fetch", drop.fetch)
    drop.options.wholePageComments = false
    drop.reviews.set(site, [review])
    expect(await start(site, { drop: DROP })).toMatchObject({ targets: [review, { id: "notes" }] })
  })

  test("when the index can't be reached, a site it didn't list asks Drop nothing more", async () => {
    const { siteIndex } = await import("../lib/notes")
    const index = await siteIndex({ fresh: true })
    await fakeBrowser.storage.session.set({ [`index:${index!.connection}`]: { ...index, at: 0 } })
    const offline = vi.fn(() => Promise.reject(new TypeError("offline")))
    vi.stubGlobal("fetch", offline)
    expect(await ask({ type: "session" })).toBeNull()
    expect(offline).toHaveBeenCalledTimes(1)
  })

  test("connect creates the notes, and the next session and index know them", async () => {
    const connected = await ask({ type: "connect", origin: "https://ignored.example.com" })
    expect(connected).toEqual({
      name: "Example Reviewer",
      expiresAt: expect.any(Number),
      title: "Notes on example.com",
    })
    expect(JSON.stringify(connected)).not.toContain("review-")
    expect(drop.notesDrops.has(site)).toBe(true)
    expect(await ask({ type: "session" })).toEqual(connected)
    expect(await fakeBrowser.storage.local.get("picked")).toEqual({})
  })

  test("list, call and upload reach the review API with the session's token", async () => {
    await ask({ type: "connect", origin: site })
    const bytes = Uint8Array.from({ length: 0x8001 }, (_, i) => i % 256)
    const shot = btoa(String.fromCharCode(...bytes))
    const uploaded = await ask({
      type: "upload",
      path: "/api/review/comments",
      data: { body: "Bigger button", page: "/pricing", requestId: "r1" },
      files: [{ field: "screenshot", name: "shot.webp", type: "image/webp", base64: shot }],
    })
    expect(uploaded).toMatchObject({ status: 200 })
    const [thread] = drop.threads.get(drop.notesDrops.get(site)!)!
    expect(thread).toMatchObject({ n: 1, body: "Bigger button", page: "/pricing", screenshot: expect.any(String) })
    expect(drop.shots.get(thread!.screenshot!)).toEqual(bytes)

    const listed = await ask({ type: "list", page: "/pricing", refresh: true })
    expect(JSON.parse((listed as { text: string }).text).threads).toHaveLength(1)
    const last = drop.requests.at(-1)!
    expect([last.method, new URL(last.url).pathname + new URL(last.url).search]).toEqual([
      "POST",
      "/api/review/comments/refresh?page=%2Fpricing",
    ])
    expect(last.authorization).toMatch(/^Bearer review-/)

    const image = await ask({ type: "call", path: `/api/review/images/${thread!.screenshot}`, method: "GET" })
    expect(image).toMatchObject({ status: 200, type: "image/webp", base64: shot })
    await expect(ask({ type: "call", path: "/api/review/comments", method: "DELETE" as "GET" })).rejects.toThrow()
  })

  test("presence asks for a ticket on shared reviews only", async () => {
    drop.reviews.set(site, [review])
    expect(await ask({ type: "presence", target: review.id })).toMatchObject({
      status: 200,
      text: expect.stringContaining('"ticket":"presence-ticket"'),
    })
    await ask({ type: "connect", origin: site })
    const before = drop.counts.review
    expect(await ask({ type: "presence" })).toMatchObject({ status: 404 })
    expect(drop.counts.review).toBe(before)
  })

  test("capture takes the visible tab of the sender's window, and only while the tab shows", async () => {
    const capture = vi
      .spyOn(fakeBrowser.tabs, "captureVisibleTab")
      // SAFETY: the fake types captureVisibleTab as returning void; the real API resolves to a data URL.
      .mockImplementation((async () => "data:image/png;base64,AAAA") as never)
    const get = vi.spyOn(fakeBrowser.tabs, "get")
    get.mockResolvedValueOnce({ id: 7, active: true } as never)
    expect(await ask({ type: "capture" })).toEqual({ dataUrl: "data:image/png;base64,AAAA" })
    expect(capture).toHaveBeenCalledWith(1, { format: "png" })
    get.mockResolvedValueOnce({ id: 7, active: false } as never)
    await expect(ask({ type: "capture" })).rejects.toThrow("Show this tab")
  })

  test("open sends the token to Drop's own page, never back to the page", async () => {
    const tab = vi.spyOn(fakeBrowser.tabs, "create").mockResolvedValue({} as never)
    const popup = vi.spyOn(fakeBrowser.windows, "create").mockResolvedValue({} as never)
    await ask({ type: "connect", origin: site })
    expect(await ask({ type: "open", what: "review" })).toEqual({ opened: true })
    expect(tab).toHaveBeenCalledWith({
      url: expect.stringMatching(/^https:\/\/drop\.example\.com\/review\/open#review-/),
    })
    await ask({ type: "open", what: "review", comment: 7 })
    expect(tab).toHaveBeenCalledWith({ url: expect.stringMatching(/\/review\/open\?comment=7#review-/) })
    await ask({ type: "open", what: "copy-link", comment: 7 })
    expect(popup).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringMatching(/\/review\/open\?copy=&comment=7#review-/), type: "popup" }),
    )
    const path = "/plans?billing=yearly#compare"
    await ask({ type: "open", what: "copy-link", path, comment: 3 })
    expect(popup).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining(`/review/open?copy=&path=${encodeURIComponent(path)}&comment=3#review-`),
      }),
    )
    await ask({ type: "open", what: "copy-prompt" })
    expect(popup).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringMatching(/\/review\/open\?prompt#review-/), type: "popup" }),
    )
    await ask({ type: "open", what: "copy-prompt", path, comment: 2 })
    expect(popup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: expect.stringMatching(/\/review\/open\?prompt=&comment=2#review-/),
        type: "popup",
      }),
    )
    await ask({ type: "open", what: "copy-link", path, comment: 5, reply: "a+b" })
    expect(popup).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining(
          `/review/open?copy=&path=${encodeURIComponent(path)}&comment=5&reply=a%2Bb#review-`,
        ),
      }),
    )
  })

  test("a request from another version of the script is refused", async () => {
    const { host } = await import("../lib/host")
    // SAFETY: a request as an older script would send it.
    const old = { v: 0, type: "session", target: "notes" } as unknown as ReviewHostRequest
    await expect(host(old, from, { drop: DROP, connection: null })).rejects.toThrow("Reload the page.")
  })

  test("sign-out ends the old transport and a replacement link requires explicit confirmation", async () => {
    const { linked, unlink } = await import("../lib/oauth")
    const original = { drop: DROP, connection: (await linked())!.id }
    await ask({ type: "connect", origin: site }, original)
    await unlink()
    const upload = { type: "upload", path: "/api/review/comments", data: { body: "old draft" }, files: [] } as const
    expect(await ask({ ...upload, files: [] }, original)).toMatchObject({ status: 401 })
    const replacement = await linkTo(drop)
    const before = sent()
    expect(await ask({ ...upload, files: [] }, original)).toMatchObject({ status: 401 })
    expect(await ask({ type: "open", what: "review" }, original)).toEqual({ opened: false })
    expect(sent()).toBe(before)
    expect(await ask({ type: "connect", origin: site, changeDestination: true }, original)).toEqual({
      destination: {
        drop: DROP,
        connection: replacement.id,
        targets: [{ id: "notes", name: "My notes", access: "Private" }],
      },
    })
    expect(drop.requests.filter((request) => request.url.endsWith("/api/review/comments"))).toHaveLength(0)
  })

  test("ordinary HTTP keeps local tools but does not offer a writable target", async () => {
    const { host, start } = await import("../lib/host")
    const origin = "http://intranet.example.com"
    const state = await start(origin, { drop: DROP })
    expect(state).toMatchObject({ targets: [], commentError: expect.stringContaining("HTTPS") })
    if ("blocked" in state) throw new Error("Local tools should be available")
    await expect(
      host({ v: 1, type: "connect", target: "notes", origin }, { ...from, origin, url: new URL(origin) }, state),
    ).rejects.toThrow("HTTPS")
    expect(sent()).toBe(0)
    expect(await start("http://localhost:8080", { drop: DROP })).toMatchObject({ targets: [{ id: "notes" }] })
  })
})
