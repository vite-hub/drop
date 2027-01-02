import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { createFakeDrop, DROP, linkTo, type FakeDrop } from "./fake-drop"

let drop: FakeDrop
let connection: string

beforeEach(async () => {
  drop = createFakeDrop()
  vi.stubGlobal("fetch", drop.fetch)
  await fakeBrowser.storage.local.set({ drop: DROP })
  connection = (await linkTo(drop)).id
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const site = "https://example.com"
const review = { id: "review-1", name: "Acme launch", access: "Team" }

describe("review sessions", () => {
  test("one session per site and target, reused until shortly before it expires", async () => {
    drop.reviews.set(site, [review])
    const notes = await import("../lib/notes")
    const first = (await notes.reviewSession(site, review.id))!
    expect(await notes.reviewSession(site, review.id)).toEqual(first)
    expect(drop.counts.session).toBe(1)

    await notes.reviewSession(site, "notes", { create: true })
    await notes.reviewSession("https://www.example.com", "notes", { create: true })
    expect(drop.counts.session).toBe(3)

    vi.useFakeTimers({ now: first.expiresAt - 10_000, toFake: ["Date"] })
    const next = (await notes.reviewSession(site, review.id))!
    expect(next.token).not.toBe(first.token)
    expect(drop.counts.session).toBe(4)
  })

  test("a site without notes answers no session and creates nothing until asked to", async () => {
    const notes = await import("../lib/notes")
    expect(await notes.reviewSession(site, "notes")).toBeNull()
    expect(drop.notesDrops.size).toBe(0)
    expect(JSON.parse(drop.requests.findLast((r) => r.url.endsWith("/session"))!.body!)).toEqual({
      origin: site,
      target: "notes",
    })

    const created = (await notes.reviewSession(site, "notes", { create: true }))!
    expect(created.reply).toEqual({
      name: "Example Reviewer",
      expiresAt: created.expiresAt,
      title: "Notes on example.com",
    })
    expect(JSON.parse(drop.requests.findLast((r) => r.url.endsWith("/session"))!.body!)).toEqual({
      origin: site,
      target: "notes",
      create: true,
    })
    expect(drop.notesDrops.size).toBe(1)
    expect(await notes.reviewSession(site, "notes")).toEqual(created)
  })

  test("callers that arrive together share one session request", async () => {
    drop.reviews.set(site, [review])
    const notes = await import("../lib/notes")
    const sessions = await Promise.all(Array.from({ length: 4 }, () => notes.reviewSession(site, review.id)))
    expect(new Set(sessions.map((s) => s?.token)).size).toBe(1)
    expect(drop.counts.session).toBe(1)
  })

  test("tabs waiting for a missing notes session share the request to create it", async () => {
    const notes = await import("../lib/notes")
    const [lookup, first, second] = await Promise.all([
      notes.reviewSession(site, "notes"),
      notes.reviewSession(site, "notes", { create: true }),
      notes.reviewSession(site, "notes", { create: true }),
    ])
    expect(lookup).toBeNull()
    expect(first).not.toBeNull()
    expect(second).toBe(first)
    expect(drop.counts.session).toBe(2)
  })

  test("unlinking forgets every session", async () => {
    const notes = await import("../lib/notes")
    const oauth = await import("../lib/oauth")
    await notes.reviewSession(site, "notes", { create: true })
    await oauth.unlink()
    await expect(notes.reviewSession(site, "notes")).rejects.toThrow(oauth.Unlinked)
  })
})

describe("review API proxy", () => {
  test("sends the review token for the site, and starts a new session after a 401", async () => {
    const notes = await import("../lib/notes")
    await notes.reviewSession(site, "notes", { create: true })
    const reply = await notes.reviewFetch(site, "notes", "/api/review/comments?page=%2F", { method: "GET" })
    expect(reply).toMatchObject({ status: 200, text: expect.stringContaining('"origin":"https://example.com"') })

    drop.reviewTokens.clear()
    const again = await notes.reviewFetch(site, "notes", "/api/review/comments?page=%2F", { method: "GET" })
    expect(again.status).toBe(200)
    expect(drop.counts.session).toBe(2)
  })

  test("without a session, the review API answers 401 without asking the Drop", async () => {
    const notes = await import("../lib/notes")
    const reply = await notes.reviewFetch(site, "notes", "/api/review/comments?page=%2F", { method: "GET" })
    expect(reply.status).toBe(401)
    expect(drop.counts.review).toBe(0)
  })

  test("a revoked grant returns 401, while an offline request still rejects", async () => {
    const notes = await import("../lib/notes")
    await notes.reviewSession(site, "notes", { create: true })
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
    await expect(notes.reviewFetch(site, "notes", "/api/review/comments", { method: "GET" })).rejects.toThrow("offline")
    vi.stubGlobal("fetch", drop.fetch)
    drop.revokeAll()
    drop.reviewTokens.clear()
    await fakeBrowser.storage.session.remove(`access:${connection}`)
    await expect(notes.reviewFetch(site, "notes", "/api/review/comments", { method: "GET" })).resolves.toMatchObject({
      status: 401,
    })
  })

  test("images come back as base64", async () => {
    const notes = await import("../lib/notes")
    await notes.reviewSession(site, "notes", { create: true })
    drop.shots.set("abc", new Uint8Array([0x52, 0x49, 0x46, 0x46]))
    const reply = await notes.reviewFetch(site, "notes", "/api/review/images/abc", { method: "GET" })
    expect(reply).toEqual({ status: 200, type: "image/webp", base64: "UklGRg==" })
  })

  test("refuses paths outside the review API and inside the notes API", async () => {
    const notes = await import("../lib/notes")
    for (const path of [
      "/api/drops",
      "/api/review/notes/index",
      "/api/review/../auth/oauth2/token",
      "https://evil.example.com/api/review/comments",
      "//evil.example.com/api/review/comments",
    ])
      await expect(notes.reviewFetch(site, "notes", path, { method: "GET" })).rejects.toThrow(notes.NotesError)
    expect(drop.counts.review).toBe(0)
  })
})

describe("notes API", () => {
  test("checking an index of exact sites parses the tab URL at most once", async () => {
    const { indexed } = await import("../lib/notes")
    const origins = Array.from({ length: 1000 }, (_, i) => `https://site${i}.example.com`)
    const index = { connection, drop: DROP, origins, at: Date.now() }
    const parse = vi.fn(URL)
    vi.stubGlobal("URL", parse)
    expect(indexed(index, origins.at(-1)!)).toBe(true)
    expect(parse.mock.calls.length).toBeLessThanOrEqual(1)
    expect(indexed({ ...index, origins: ["http://example.com"] }, "http://example.com")).toBe(false)
  })

  test("the index is kept for the browser session and revalidates with its ETag", async () => {
    drop.reviews.set(site, [review])
    const notes = await import("../lib/notes")
    const first = await notes.siteIndex()
    expect(first).toMatchObject({ origins: [site], etag: expect.any(String) })
    expect(await notes.siteIndex()).toEqual(first)
    expect(drop.counts.index).toBe(1)
    expect(await fakeBrowser.storage.session.get(`index:${connection}`)).toEqual({ [`index:${connection}`]: first })

    await notes.siteIndex({ fresh: true })
    expect(drop.requests.findLast((r) => r.url.endsWith("/index"))).toBeDefined()
    expect(drop.counts.index).toBe(2)
    expect(notes.indexed(await notes.siteIndex(), site)).toBe(true)
    expect(notes.indexed(await notes.siteIndex(), "https://example.org")).toBe(false)
  })

  test("a failed read is isolated to its connection and can be retried", async () => {
    const { lastIndex, siteIndex } = await import("../lib/notes")
    const first = await siteIndex()
    const { session } = await import("../lib/storage")
    const get = vi.spyOn(session, "get").mockRejectedValueOnce(new Error("storage failed"))
    const failed = lastIndex(DROP, connection)
    const other = lastIndex(DROP, "other")
    await expect(failed).rejects.toThrow("storage failed")
    expect(await other).toBeUndefined()
    expect(await lastIndex(DROP, connection)).toEqual(first)
    get.mockRestore()
  })

  test("a pending read cannot hide a new note or survive unlinking", async () => {
    const { lastIndex, reviewSession, siteIndex } = await import("../lib/notes")
    const { unlink } = await import("../lib/oauth")
    const first = await siteIndex()
    const pending = Promise.withResolvers<typeof first>()
    const { session } = await import("../lib/storage")
    const get = vi.spyOn(session, "get").mockReturnValueOnce(pending.promise)
    const previous = lastIndex(DROP, connection)
    await reviewSession(site, "notes", { create: true })
    expect((await lastIndex(DROP, connection))?.origins).toEqual([site])

    get.mockReturnValueOnce(pending.promise)
    const beforeUnlink = lastIndex(DROP, connection)
    await unlink({ revoke: false })
    expect(await lastIndex(DROP, connection)).toBeUndefined()
    pending.resolve(first)
    await Promise.all([previous, beforeUnlink])
    get.mockRestore()
  })

  test("creating notes adds the site to the index without asking again", async () => {
    const notes = await import("../lib/notes")
    expect(notes.indexed(await notes.siteIndex(), site)).toBe(false)
    await notes.reviewSession(site, "notes", { create: true })
    expect(notes.indexed(await notes.siteIndex(), site)).toBe(true)
    expect(drop.counts.index).toBe(1)
    drop.notesDrops.delete(site)
    expect(notes.indexed(await notes.siteIndex({ fresh: true }), site)).toBe(false)
  })

  test("notes created in different tabs both stay in the site index", async () => {
    const notes = await import("../lib/notes")
    const sites = [site, "https://example.org"]
    await notes.siteIndex()
    await Promise.all(sites.map((origin) => notes.reviewSession(origin, "notes", { create: true })))
    expect((await notes.siteIndex())?.origins.sort()).toEqual(sites)
    expect(drop.counts.index).toBe(1)
  })

  test.each(["initial", "unchanged", "changed"])("a late %s index keeps newly created notes", async (kind) => {
    const notes = await import("../lib/notes")
    const removed = "https://example.net"
    if (kind === "changed") drop.reviews.set(removed, [review])
    if (kind !== "initial") await notes.siteIndex()
    drop.reviews.delete(removed)
    const pending = Promise.withResolvers<() => void>()
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const response = await drop.fetch(input, init)
      if (input.endsWith("/index")) await new Promise<void>((resolve) => pending.resolve(resolve))
      return response
    })

    const refresh = notes.siteIndex({ fresh: true })
    const finish = await pending.promise
    await notes.reviewSession(site, "notes", { create: true })
    finish()
    expect(notes.indexed(await refresh, site)).toBe(true)
    expect(notes.indexed(await notes.siteIndex(), site)).toBe(true)
    expect(notes.indexed(await notes.siteIndex(), removed)).toBe(false)
    expect(drop.counts.index).toBe(kind === "initial" ? 1 : 2)
    vi.stubGlobal("fetch", drop.fetch)
    drop.notesDrops.delete(site)
    expect(notes.indexed(await notes.siteIndex({ fresh: true }), site)).toBe(false)
  })

  test("targets send the site's origin with the access token, and always end with the notes", async () => {
    const fields = { type: "object", properties: { details: { type: "string", title: "Details" } } }
    const target = { ...review, fields }
    drop.reviews.set(site, [target])
    const notes = await import("../lib/notes")
    expect(await notes.siteTargets(site)).toEqual([target, notes.NOTES_TARGET])
    const request = drop.requests.findLast((r) => r.url.endsWith("/targets"))!
    expect(JSON.parse(request.body!)).toEqual({ origin: site })
    expect(request.authorization).toMatch(/^Bearer access-/)
  })
})
