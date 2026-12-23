import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import type { Browser } from "wxt/browser"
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
afterEach(() => vi.unstubAllGlobals())

const site = "https://example.com"
const review = { id: "review-1", name: "Acme launch", access: "Team" }
// SAFETY: the router reads only the tab's id and window, so a tab with just those stands in for a full Tab.
const content = {
  id: "test-extension-id",
  url: `${site}/pricing?plan=team`,
  frameId: 0,
  tab: { id: 7, windowId: 1 },
} as Browser.runtime.MessageSender
const hostRequest = (request: object) => ({
  type: "review.host",
  binding: { drop: DROP, connection },
  request: { v: 1, target: "notes", ...request },
})
const page = { id: "test-extension-id", url: "chrome-extension://test-extension-id/popup.html" }

/**
 * Starts the background's real listener and records every answer it gives and every message it sends to a tab, by
 * the kind of sender that asked.
 */
async function background() {
  const { startBackground } = await import("../lib/background")
  const toContent: unknown[] = []
  const toPage: unknown[] = []
  const tabMessages: unknown[] = []
  vi.spyOn(fakeBrowser.tabs, "sendMessage").mockImplementation(async (_tab: number, message: unknown) => {
    tabMessages.push(message)
    return true
  })
  // Menus and commands aren't part of this test, and the fake browser doesn't implement their events.
  vi.spyOn(fakeBrowser.contextMenus.onClicked, "addListener").mockImplementation(() => undefined)
  vi.spyOn(fakeBrowser.commands.onCommand, "addListener").mockImplementation(() => undefined)
  startBackground()
  async function ask(message: object, sender: object) {
    const reply = await new Promise((resolve) => void fakeBrowser.runtime.onMessage.trigger(message, sender, resolve))
    ;(sender === page ? toPage : toContent).push(reply)
    return reply as { ok: boolean; value?: unknown; error?: string }
  }
  return { ask, toContent, toPage, tabMessages }
}

const slow = () => new Promise((resolve) => setTimeout(resolve, 45_000))

describe("router", () => {
  test("keeps the background running until a slow answer arrives", async () => {
    vi.useFakeTimers()
    const { route } = await import("../lib/router")
    const calls = vi.spyOn(fakeBrowser.runtime, "getPlatformInfo").mockResolvedValue({} as never)
    // SAFETY: route only looks up the one handler this message names.
    const handlers = { page: { "capture.save": slow }, content: {} } as never
    const answer = route({ type: "capture.save", tabId: 7, count: 1 }, page, handlers)
    await vi.advanceTimersByTimeAsync(45_000)
    expect(await answer).toMatchObject({ ok: true })
    expect(calls).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  test("capture progress is limited to titles in the original tab and site", async () => {
    const { ask } = await background()
    await fakeBrowser.storage.session.set({
      "capture:7": {
        origin: site,
        drop: DROP,
        connection,
        screens: [{ title: "Home", html: "private" }],
        assets: {},
        missing: [],
      },
    })
    expect(await ask({ type: "capture.progress" }, content)).toEqual({
      ok: true,
      value: { titles: ["Home"], missing: 0 },
    })
    for (const sender of [
      { ...content, url: "https://other.example" },
      { ...content, tab: { id: 8 } },
    ])
      expect(await ask({ type: "capture.progress", tabId: 7 }, sender)).toEqual({ ok: true, value: null })
  })

  test("no OAuth or review token reaches a content script", async () => {
    const { ask, toContent, tabMessages } = await background()

    drop.reviews.set(site, [review])
    expect(await ask({ type: "notes.targets" }, content)).toMatchObject({
      ok: true,
      value: { drop: DROP, targets: [review, { id: "notes" }] },
    })
    expect(await ask(hostRequest({ type: "connect", origin: site }), content)).toMatchObject({ ok: true })
    expect(await ask(hostRequest({ type: "session" }), content)).toMatchObject({ ok: true })
    expect(await ask(hostRequest({ type: "list", page: "/" }), content)).toMatchObject({ ok: true })
    expect(
      await ask(
        hostRequest({ type: "upload", path: "/api/review/comments", data: { body: "Hi", page: "/" }, files: [] }),
        content,
      ),
    ).toMatchObject({ ok: true, value: { status: 200 } })
    expect(await ask(hostRequest({ type: "presence", target: review.id }), content)).toMatchObject({
      ok: true,
      value: { status: 200, text: expect.stringContaining("presence-ticket") },
    })
    await ask(hostRequest({ type: "call", path: "/api/review/notes/session", method: "POST" }), content)
    await ask({ type: "state.get" }, content)
    await ask({ type: "pill.closed" }, content)

    const secrets = drop.secrets()
    expect(secrets.length).toBeGreaterThanOrEqual(3)
    const sent = JSON.stringify([...toContent, ...tabMessages])
    for (const secret of secrets) expect(sent).not.toContain(secret)
    expect(sent).not.toMatch(/\b(access|refresh|review)-[0-9a-f]{16}\b/)
  })

  test("the site comes from the sender, never from the message", async () => {
    const { ask } = await background()
    await ask(hostRequest({ type: "connect", origin: "https://other.example.com" }), content)
    const request = drop.requests.findLast((r) => r.url.endsWith("/api/review/notes/session"))!
    expect(JSON.parse(request.body!)).toEqual({ origin: site, target: "notes", create: true })
  })

  test("content scripts can't send page messages, and pages can't send content messages", async () => {
    const { ask } = await background()
    expect(await ask({ type: "link.remove" }, content)).toEqual({
      ok: false,
      error: "link.remove isn't answered here.",
    })
    expect(await ask(hostRequest({ type: "list", page: "/" }), page)).toMatchObject({ ok: false })
    expect(await ask({ type: "state.get" }, page)).toMatchObject({ ok: true, value: { drop: DROP } })
  })

  test("frames and other extensions get no answer", async () => {
    const { ask } = await background()
    expect(await ask({ type: "notes.targets" }, { ...content, frameId: 3 })).toMatchObject({ ok: false })
    expect(await ask({ type: "notes.targets" }, { ...content, id: "another-extension" })).toBeUndefined()
  })

  test("a reply that holds a token is refused", async () => {
    const { route } = await import("../lib/router")
    const { hold } = await import("../lib/secrets")
    hold("review-0123456789abcdef")
    const handlers = {
      page: {},
      content: { "notes.targets": async () => ({ leaked: "review-0123456789abcdef" }) },
    }
    // SAFETY: a partial handler table is enough for the one message this test sends.
    const reply = await route({ type: "notes.targets" }, content, handlers as never)
    expect(reply).toEqual({ ok: false, error: "Refused: the answer held a token." })
  })
})

test("site and page rules isolate two sign-ins and reject stale toolbars after navigation or disconnect", async () => {
  const { ask } = await background()
  const team = createFakeDrop("https://team.example.org")
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return (url.origin === team.drop ? team : drop).fetch(input, init)
  })
  vi.spyOn(fakeBrowser.tabs, "query").mockResolvedValue([] as never)
  expect(await ask({ type: "deployment.add", drop: team.drop }, page)).toMatchObject({ ok: true })
  const second = await linkTo(team)
  const rule = { type: "rule.set", address: site, drop: team.drop }
  expect(await ask(rule, content)).toMatchObject({ ok: false })
  expect(await ask(rule, page)).toMatchObject({ ok: true, value: { drop: DROP } })
  expect(await ask({ ...rule, address: site + "/mine", drop: DROP }, page)).toMatchObject({ ok: true })
  drop.requests.length = team.requests.length = 0

  const binding = { drop: team.drop, connection: second.id }
  const teamRequest = (request: object) => ({ ...hostRequest(request), binding })
  const upload = {
    type: "upload",
    path: "/api/review/comments",
    data: { body: "Team only", page: "/pricing" },
    files: [],
  }
  expect(await ask({ type: "notes.targets" }, content)).toMatchObject({
    value: { ...binding, pages: { only: false, paths: ["/mine"] } },
  })
  expect(await ask(teamRequest({ type: "connect" }), content)).toMatchObject({ ok: true })
  expect(await ask(teamRequest(upload), content)).toMatchObject({ value: { status: 200 } })
  expect(team.threads.get(team.notesDrops.get(site)!)).toMatchObject([{ body: "Team only" }])
  expect(await ask(hostRequest(upload), content)).toMatchObject({ value: { status: 401 } })
  expect(drop.requests).toEqual([])

  const mine = { ...content, tab: { ...content.tab, url: site + "/mine?filters=all" } }
  const gone = { ...content, tab: { ...content.tab, url: "https://another.example.org" } }
  expect(await ask({ type: "notes.targets" }, gone)).toMatchObject({ ok: false })
  expect(await ask({ type: "notes.targets" }, mine)).toMatchObject({ value: { drop: DROP, connection } })
  expect(await ask(teamRequest(upload), mine)).toMatchObject({ value: { status: 401 } })
  expect(await ask(hostRequest({ type: "connect" }), mine)).toMatchObject({ ok: true })
  expect(await ask({ type: "link.remove", drop: team.drop }, page)).toMatchObject({ ok: true })
  expect(await ask({ type: "notes.targets" }, content)).toMatchObject({ value: { drop: team.drop, connection: null } })
  expect(await ask(teamRequest(upload), content)).toMatchObject({ value: { status: 401 } })
  expect(await ask(hostRequest({ type: "session" }), mine)).toMatchObject({ value: { name: "Example Reviewer" } })
  expect(drop.threads.size).toBe(0)
})
