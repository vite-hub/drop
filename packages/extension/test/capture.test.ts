import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { captureScreen, discardCapture, saveCapture, stopCapture } from "../lib/capture"
import { crawl, destinations } from "../lib/crawl"
import { session } from "../lib/storage"
import { DROP } from "./fake-drop"

const origin = "https://app.example.org"
const email = "test@example.org"
const start = () => captureScreen(7, origin, DROP)
const draft = () => session.get("capture:7")
let url: string
let html: string

beforeEach(async () => {
  url = origin + "/"
  html = "<h1>Home</h1>"
  await fakeBrowser.storage.local.set({ drop: DROP, links: { [DROP]: { id: "original", email, drop: DROP } } })
  // The fake browser's overloads include callback-only variants.
  vi.spyOn(fakeBrowser.tabs, "get").mockImplementation((async () => ({ url })) as never)
  vi.spyOn(fakeBrowser.action, "setBadgeText").mockImplementation(async () => {})
  vi.spyOn(fakeBrowser.tabs, "sendMessage").mockImplementation(async () => undefined)
  vi.spyOn(fakeBrowser.scripting, "executeScript").mockImplementation((async () => [
    {
      frameId: 0,
      result: {
        url,
        title: "Home",
        html,
        links: [],
        css: ["body{color:red}"],
        theme: "",
        bodyClass: "",
        bodyStyle: "",
      },
    },
  ]) as never)
  vi.stubGlobal("fetch", vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

test("deduplicates paths across queries, fragments and cycles, skipping actions and other sites", () => {
  const seen = new Set(["/"])
  const links = [
    "/?tab=a",
    "/members?team=a",
    "/members?team=b",
    "/members#about",
    "/logout",
    "/%64elete",
    "/api/items",
    "/files.zip",
    "https://other.example.org/",
  ].map((item) => new URL(item, origin).href)
  expect(destinations(links, origin, seen).map((page) => page.href)).toEqual([origin + "/members?team=a"])
  expect(destinations(links, origin, seen)).toEqual([])
})

test("keeps manual states without repeating CSS", async () => {
  await start()
  expect(fakeBrowser.scripting.executeScript).toHaveBeenCalledTimes(1)
  await start()
  expect((await draft())?.screens).toMatchObject([{ css: ["body{color:red}"] }, { css: [], styles: [0] }])
  await expect(saveCapture(7, 1)).rejects.toThrow("list changed")
  expect(fetch).not.toHaveBeenCalled()
  await discardCapture(7)
  expect(await draft()).toBeUndefined()
  expect(fakeBrowser.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 7, text: "" })
})

test("skips other origins, destinations and disconnected accounts before reading the page", async () => {
  await start()
  url = "https://other.example.org/"
  await expect(start()).rejects.toThrow("Return")
  url = origin + "/team"
  await fakeBrowser.storage.local.set({ rules: { [url]: "https://team.example.org" } })
  await expect(start()).rejects.toThrow("Return")
  url = origin + "/members"
  await fakeBrowser.storage.local.remove("links")
  await expect(start()).rejects.toThrow("Connect")
  await expect(saveCapture(7, 1)).rejects.toThrow("account changed")
  expect(fakeBrowser.scripting.executeScript).toHaveBeenCalledTimes(1)
  expect(fetch).not.toHaveBeenCalled()
})

test("a different browser account cannot receive the file and a failed save keeps the draft", async () => {
  await start()
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ email: "other@example.org" }))
  await expect(saveCapture(7, 1)).rejects.toThrow("Sign in")
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.mocked(fetch).mockImplementation(async () => Response.json({ email }))
  vi.spyOn(fakeBrowser.tabs, "create").mockImplementation((async () => ({ id: 8 })) as never)
  const remove = vi.spyOn(fakeBrowser.tabs, "remove").mockImplementation((async () => {}) as never)
  vi.mocked(fakeBrowser.tabs.get).mockImplementation((async () => ({ url, status: "complete" })) as never)
  await expect(saveCapture(7, 1)).rejects.toThrow("Couldn't load Drop")
  expect(fakeBrowser.scripting.executeScript).toHaveBeenCalledTimes(1)
  url = DROP + "/"
  vi.mocked(fakeBrowser.scripting.executeScript).mockImplementation((async () => [
    { frameId: 0, result: { status: 403 } },
  ]) as never)
  await expect(saveCapture(7, 1)).rejects.toThrow("HTTP 403")
  expect(remove).toHaveBeenCalledWith(8)
  expect((await draft())?.screens).toHaveLength(1)
})

test("an oversized screen leaves the first copy intact and the next screen can recover", async () => {
  await start()
  url = origin + "/large"
  html = "a".repeat(4 * 1024 * 1024)
  await expect(start()).rejects.toThrow("4 MiB")
  expect((await draft())?.screens).toHaveLength(1)
  url = origin + "/small"
  html = "small"
  await start()
  expect((await draft())?.screens).toHaveLength(2)
  expect((await draft())?.error).toBeUndefined()
})

test("returns temporary access after exploring and preserves an explicitly kept site", async () => {
  const remove = vi.spyOn(fakeBrowser.permissions, "remove").mockImplementation((async () => true) as never)
  await captureScreen(7, origin, DROP, 2, true)
  await stopCapture(7)
  expect(remove).toHaveBeenCalledWith({ origins: [origin + "/*"] })
  await discardCapture(7)
  await fakeBrowser.storage.local.set({ kept: [origin] })
  await captureScreen(7, origin, DROP, 2, true)
  await stopCapture(7)
  expect(remove).toHaveBeenCalledTimes(1)
})

test("bounds automatic visits even when every discovered path is unavailable", async () => {
  await start()
  const first = (await draft())!.screens[0]!
  first.links = Array.from({ length: 60 }, (_, i) => origin + "/" + i)
  const canVisit = vi.fn(async () => false)
  const append = vi.fn()
  expect(await crawl(first, 4, new AbortController().signal, canVisit, append, { windowId: 3 })).toBe(
    "Stopped at 40 pages.",
  )
  expect(canVisit).toHaveBeenCalledTimes(39)
  expect(append).not.toHaveBeenCalled()
})

test("linked pages stay in the source window and Firefox container", async () => {
  await start()
  const first = (await draft())!.screens[0]!
  first.links = [origin + "/members"]
  const source = { windowId: 3, cookieStoreId: "firefox-container-1" }
  vi.spyOn(fakeBrowser.tabs, "remove").mockImplementation((async () => {}) as never)
  const create = vi.spyOn(fakeBrowser.tabs, "create").mockImplementation((async () => ({ id: 8 })) as never)
  vi.mocked(fakeBrowser.tabs.get).mockImplementation((async () => ({
    ...source,
    cookieStoreId: "firefox-default",
    active: false,
    status: "complete",
    url: first.links[0],
  })) as never)
  const append = vi.fn()
  await crawl(first, 1, new AbortController().signal, async () => true, append, source)
  expect(create).toHaveBeenCalledWith({ ...source, active: false, url: first.links[0] })
  expect(append).not.toHaveBeenCalled()
})
