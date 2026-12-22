import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { fetchAsset } from "../lib/assets"
import { captureScreen, discardCapture, recoverFiles, saveCapture, stopCapture } from "../lib/capture"
import { crawl, destinations } from "../lib/crawl"
import { readScreen, type Screen } from "../lib/screen"
import { snapshotHtml } from "../lib/snapshot"
import { session } from "../lib/storage"
import { DROP } from "./fake-drop"

const native = fetch
const origin = "https://app.example.org"
const email = "test@example.org"
const start = () => captureScreen(7, origin, DROP)
const draft = () => session.get("capture:7")
const token = (address: string) => `drop-asset:${encodeURIComponent(address)}`
const reads = () =>
  vi.mocked(fakeBrowser.scripting.executeScript).mock.calls.filter(([{ func }]) => func === (fetchAsset as unknown))
const looks = () =>
  vi.mocked(fakeBrowser.scripting.executeScript).mock.calls.filter(([{ func }]) => func === readScreen)
let url: string
let html: string
let screen: Partial<Screen>
/** What the page can read. */
let files: Record<string, string>

beforeEach(async () => {
  url = origin + "/"
  html = "<h1>Home</h1>"
  screen = {}
  files = {}
  await fakeBrowser.storage.local.set({ drop: DROP, links: { [DROP]: { id: "original", email, drop: DROP } } })
  // The fake browser's overloads include callback-only variants.
  vi.spyOn(fakeBrowser.tabs, "get").mockImplementation((async () => ({ url })) as never)
  vi.spyOn(fakeBrowser.action, "setBadgeText").mockImplementation(async () => {})
  vi.spyOn(fakeBrowser.tabs, "sendMessage").mockImplementation(async () => undefined)
  vi.spyOn(fakeBrowser.scripting, "executeScript").mockImplementation((async ({
    func,
    args,
  }: {
    func: unknown
    args: string[]
  }) => [
    {
      frameId: 0,
      result:
        func === fetchAsset
          ? (files[args[0]!] ?? null)
          : {
              url,
              title: "Home",
              html,
              links: [],
              css: ["body{color:red}"],
              assets: [],
              unread: [],
              unpainted: 0,
              root: {},
              body: {},
              ...screen,
            },
    },
  ]) as never)
  vi.spyOn(fakeBrowser.scripting, "registerContentScripts").mockImplementation(async () => {})
  vi.spyOn(fakeBrowser.scripting, "unregisterContentScripts").mockImplementation(async () => {})
  vi.spyOn(fakeBrowser.permissions, "contains").mockImplementation((async () => false) as never)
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
  expect(looks()).toHaveLength(1)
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
  expect(looks()).toHaveLength(1)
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
  expect(looks()).toHaveLength(1)
  url = DROP + "/"
  vi.mocked(fakeBrowser.scripting.executeScript).mockImplementation((async () => [
    { frameId: 0, result: { status: 403 } },
  ]) as never)
  await expect(saveCapture(7, 1)).rejects.toThrow("HTTP 403")
  expect(remove).toHaveBeenCalledWith(8)
  expect((await draft())?.screens).toHaveLength(1)
})

test("a file the page couldn't read counts as missing", async () => {
  screen = { unread: [origin + "/sprite.svg"] }
  await start()
  expect((await draft())?.missing).toEqual([origin + "/sprite.svg"])
})

test("an oversized screen leaves the first copy intact and the next screen can recover", async () => {
  await start()
  const font = origin + "/huge.woff2"
  files[font] = "data:font/woff2;base64," + "a".repeat(4 * 1024 * 1024)
  url = origin + "/large"
  screen = { assets: [font] }
  await expect(start()).rejects.toThrow("4 MiB")
  expect((await draft())?.screens).toHaveLength(1)
  expect(await session.get(`asset:7:${font}`)).toBeUndefined()
  url = origin + "/small"
  screen = {}
  await start()
  expect((await draft())?.screens).toHaveLength(2)
  expect((await draft())?.error).toBeUndefined()
})

test("a picture that doesn't fit is made smaller once and keeps its size on the page", async () => {
  const photo = origin + "/photo.jpg"
  const small = new Blob(["small"], { type: "image/webp" })
  files[photo] = "data:image/jpeg;base64," + "a".repeat(5 * 1024 * 1024)
  screen = { assets: [photo] }
  const decode = vi.fn(async () => ({ width: 4000, height: 2000, close() {} }))
  vi.stubGlobal("createImageBitmap", decode)
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => ({ drawImage() {} })
      convertToBlob = async () => small
      constructor(
        public width: number,
        public height: number,
      ) {}
    },
  )
  vi.mocked(fetch).mockImplementation(native)
  await start()
  url = origin + "/members"
  await start()
  expect(decode).toHaveBeenCalledTimes(1)
  expect(await session.get(`asset:7:${photo}`)).toMatch(/^data:image\/svg.* width='4000' height='2000'/)
  await discardCapture(7)
  expect(await fakeBrowser.storage.session.get(null)).toEqual({})
})

test("a file that two screens use is read once, saved once, and its address stays out of the copy", async () => {
  const logo = "https://cdn.example.org/logo.png?key=private"
  files[logo] = "data:image/png;base64,bG9nbw=="
  html = `<img src="${token(logo)}">`
  screen = { css: [`.logo{mask:url("${token(logo)}#shape")}`], assets: [logo] }
  await start()
  url = origin + "/members"
  await start()
  expect(reads()).toHaveLength(1)
  const { screens, assets } = (await draft())!
  const stored = Object.fromEntries(
    await Promise.all(
      Object.keys(assets).map(async (address) => [address, (await session.get(`asset:7:${address}`))!]),
    ),
  )
  const copy = snapshotHtml(screens, stored)
  expect(copy.split(files[logo]!)).toHaveLength(2)
  expect(copy).toContain('<img src="drop-asset:0">')
  expect(copy).toContain('mask:url("drop-asset:0#shape")')
  expect(copy).not.toMatch(/cdn\.example|private/)
})

test("a missing stylesheet keeps its address for later, then brings its own files along", async () => {
  const sheet = "https://cdn.example.org/ui/app.css"
  const font = "https://cdn.example.org/fonts/ui.woff2"
  screen = { css: [`@import url("${token(sheet)}");`], assets: [sheet] }
  await start()
  expect((await draft())?.missing).toEqual([sheet])
  expect(snapshotHtml((await draft())!.screens, {})).not.toContain("cdn.example")

  vi.stubGlobal(
    "FileReader",
    class {
      result = ""
      onloadend = () => {}
      async readAsDataURL(file: Blob) {
        this.result = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`
        this.onloadend()
      }
    },
  )
  vi.mocked(fakeBrowser.permissions.contains).mockImplementation((async () => true) as never)
  const remove = vi.spyOn(fakeBrowser.permissions, "remove").mockImplementation((async () => true) as never)
  const served: Record<string, Blob> = {
    [sheet]: new Blob(["@font-face{font-family:UI;src:url(../fonts/ui.woff2)}"], { type: "text/css" }),
    [font]: new Blob(["font"], { type: "font/woff2" }),
  }
  vi.mocked(fetch).mockImplementation(async (input) => {
    const { url: address } = new Request(input)
    return address.startsWith("data:") ? native(address) : new Response(served[address])
  })
  await recoverFiles(7, ["https://cdn.example.org"])
  const { screens, missing } = (await draft())!
  expect(missing).toEqual([])
  expect(screens[0]?.css).toEqual([`@font-face{font-family:UI;src:url("${token(font)}")}`])
  expect(await session.get(`asset:7:${font}`)).toBe("data:font/woff2;base64,Zm9udA==")
  expect(remove).toHaveBeenCalledWith({ origins: ["https://cdn.example.org/*"] })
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
  expect(await crawl(first, 4, new AbortController().signal, canVisit, append, { windowId: 3 }, vi.fn())).toBe(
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
  await crawl(first, 1, new AbortController().signal, async () => true, append, source, vi.fn())
  expect(create).toHaveBeenCalledWith({ ...source, active: false, url: first.links[0] })
  expect(append).not.toHaveBeenCalled()
})

test("breaks import cycles while preserving repeated sibling imports", async () => {
  const a = origin + "/a.css"
  const b = origin + "/b.css"
  files[a] = "data:text/css,a"
  files[b] = "data:text/css,b"
  screen = { css: [`@import url("${token(a)}");`], assets: [a] }
  let fetchCount = 0
  vi.stubGlobal("fetch", async (data: string) => {
    if (++fetchCount > 3) throw new Error("cyclic import")
    return new Response(data === files[a] ? '@import "b.css";@import "b.css";a{}' : '@import "a.css";b{}')
  })
  await start()
  expect((await draft())?.screens[0]?.css).toEqual(["b{}b{}a{}"])
})
