import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { fetchAsset } from "../lib/assets"
import { captureScreen, discardCapture, recoverFiles, saveCapture, stopCapture } from "../lib/capture"
import { crawl, destinations, routerLinks, TooLarge, waitForPage } from "../lib/crawl"
import * as screenModule from "../lib/screen"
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

class FakeFileReader {
  result = ""
  onloadend = () => {}
  async readAsDataURL(file: Blob) {
    this.result = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`
    this.onloadend()
  }
}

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
          : func === routerLinks
            ? []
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
  vi.stubGlobal("FileReader", FakeFileReader)
})
afterEach(() => vi.unstubAllGlobals())

test("stores repeated inline images once and keeps each complete image URL distinct", async () => {
  const first = "data:image/png;base64," + "A".repeat(8192)
  const second = first + "BBBB"
  html = [first, second, first].map((src) => `<img src="${src}">`).join("")
  await start()
  const { screens } = (await draft())!
  const [a, b] = screens[0]!.assets
  expect(await session.get(`asset:7:${a}`)).toBe(first)
  expect(await session.get(`asset:7:${b}`)).toBe(second)
  expect(screens[0]!.html).toBe([a, b, a].map((id) => `<img src="${token(id!)}">`).join(""))
})

test("deduplicates paths across queries, fragments and cycles, skipping actions and other sites", () => {
  const seen = new Set(["/"])
  const links = [
    "/?tab=a",
    "/members?team=a",
    "/members?team=b",
    "/members#about",
    "/members/",
    "/#/people?team=a",
    "/#/people",
    "/logout",
    "/%64elete",
    "/api/items",
    "/files.zip",
    "https://other.example.org/",
  ].map((item) => new URL(item, origin).href)
  expect(destinations(links, origin, seen).map((page) => page.href)).toEqual([
    origin + "/members?team=a",
    origin + "/#/people?team=a",
  ])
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

test("asks again for a file the site refused, once every page is read", async () => {
  const image = "https://cdn.example.org/a.png"
  html = `<img src="${token(image)}">`
  screen = { assets: [image] }
  vi.mocked(fakeBrowser.permissions.contains).mockImplementation((async () => true) as never)
  const busy = new Response(null, { status: 429 })
  vi.mocked(fetch).mockResolvedValueOnce(busy).mockResolvedValueOnce(busy)
  vi.mocked(fetch).mockImplementation(
    async () => new Response(new Blob(["image"], { type: "image/png" }), { headers: { "content-type": "image/png" } }),
  )
  await captureScreen(7, origin, DROP, 1)
  await vi.waitFor(async () => expect((await draft())?.running).toBe(false))
  expect((await draft())?.missing).toEqual([])
  expect(await session.get(`asset:7:${image}`)).toMatch(/^data:image\/png/)
})

test("bounds automatic visits even when every discovered path is unavailable", async () => {
  await start()
  const first = (await draft())!.screens[0]!
  first.links = Array.from({ length: 120 }, (_, i) => origin + "/" + i)
  const canVisit = vi.fn(async () => false)
  const append = vi.fn()
  expect(await crawl(first, 4, new AbortController().signal, canVisit, append, { windowId: 3 }, vi.fn(), {})).toMatch(
    /^Stopped at 100 pages, with 21 more found\. Skipped 99 pages/,
  )
  expect(canVisit).toHaveBeenCalledTimes(99)
  expect(append).not.toHaveBeenCalled()
})

test("bounds path parsing by the number of links when choosing between sections", async () => {
  await start()
  const first = (await draft())!.screens[0]!
  first.links = Array.from({ length: 200 }, (_, i) => origin + `/teams/${i % 10}/people/${i}`)
  const parse = vi.spyOn(screenModule, "pageOf")
  try {
    await crawl(first, 100, new AbortController().signal, async () => false, vi.fn(), { windowId: 3 }, vi.fn(), {})
    expect(parse.mock.calls.length).toBeLessThan(first.links.length * 5)
  } finally {
    parse.mockRestore()
  }
})

test("keeps waiting for a page while someone looks at its tab", async () => {
  vi.mocked(fakeBrowser.tabs.get).mockResolvedValue({ active: true, status: "complete", url: origin + "/" } as never)
  expect((await waitForPage(1))?.href).toBe(origin + "/")
})

/** Crawls a site given as each page's links, or as the page it redirects to. */
async function explore(
  site: Record<string, string[] | string>,
  depth: number,
  append = vi.fn(async () => {}),
  settled: Record<string, string> = {},
) {
  vi.useFakeTimers()
  const tabs: string[] = []
  vi.spyOn(fakeBrowser.tabs, "remove").mockImplementation((async () => {}) as never)
  vi.spyOn(fakeBrowser.tabs, "create").mockImplementation((async ({ url: address }: { url: string }) => ({
    id: tabs.push(address.slice(origin.length)) - 1,
  })) as never)
  vi.mocked(fakeBrowser.tabs.get).mockImplementation((async (id: number) => {
    const page = site[tabs[id]!]
    return { active: false, status: "complete", url: origin + (typeof page === "string" ? page : tabs[id]) }
  }) as never)
  const page = (path: string) => ({
    ...(screen as Screen),
    url: origin + path,
    links: (site[path] as string[]).map((link) => origin + link),
    files: {},
  })
  const redirects: Record<string, string> = {}
  const read = async (_: number, address: string) => page(settled[address] ?? address.slice(origin.length))
  const run = crawl(
    page("/"),
    depth,
    new AbortController().signal,
    async () => true,
    append,
    { windowId: 3 },
    read,
    redirects,
  )
  try {
    await vi.runAllTimersAsync()
    return { tabs, redirects, note: await run }
  } finally {
    vi.useRealTimers()
  }
}

test("takes turns between sections, so a long list doesn't hide the rest of the app", async () => {
  const people = Array.from({ length: 200 }, (_, i) => `/people/${i}`)
  const site = Object.fromEntries(people.map((path) => [path, [path + "/edit"]]))
  for (const path of people) site[path + "/edit"] = []
  const { tabs, note } = await explore(
    { ...site, "/": ["/people", "/reports"], "/people": people, "/reports": ["/reports/sales"], "/reports/sales": [] },
    100,
  )
  expect(tabs).toHaveLength(99)
  expect(tabs.indexOf("/reports/sales")).toBeLessThan(8)
  expect(tabs.filter((path) => path.endsWith("/edit")).length).toBeGreaterThan(40)
  expect(note).toContain("Stopped at 100 pages")
})

test("skips router entries excluded by an action label", async () => {
  screen.excluded = [origin + "/session/end?source=menu"]
  const { tabs } = await explore({ "/": ["/session/end", "/reports"], "/reports": [] }, 100)
  expect(tabs).toEqual(["/reports"])
})

test("deduplicates hash redirects during settling and replays the original link", async () => {
  const append = vi.fn(async () => {})
  const from = "/#/settings"
  const to = "/#/settings/profile"
  const { redirects, note } = await explore({ "/": [from, to], [to]: [] }, 100, append, { [origin + from]: to })
  expect(note).toBeUndefined()
  expect(append).toHaveBeenCalledTimes(1)
  expect(redirects).toEqual({ [from]: to })
  const screens = ["/", to].map((path) => ({
    ...(screen as Screen),
    url: origin + path,
    title: path,
    html: "",
    links: [origin + from],
    css: [],
    assets: [],
    styles: [],
    root: {},
    body: {},
  }))
  expect(snapshotHtml(screens, {}, redirects)).toContain('data-targets="1"')
})

test("keeps the page a link redirects to, once", async () => {
  const append = vi.fn(async () => {})
  const { redirects, note } = await explore(
    {
      "/": ["/settings", "/start"],
      "/settings": "/settings/profile",
      "/settings/profile": ["/settings"],
      "/start": "/",
    },
    100,
    append,
  )
  expect(append).toHaveBeenCalledTimes(1)
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ url: origin + "/settings/profile" }))
  expect(redirects).toEqual({ "/settings": "/settings/profile", "/start": "/" })
  expect(note).toBeUndefined()
  const screens = ["/", "/settings/profile"].map((path) => ({
    ...(screen as Screen),
    url: origin + path,
    title: path,
    html: "",
    links: [origin + "/settings", origin + "/start"],
    css: [],
    assets: [],
    styles: [],
    root: {},
    body: {},
  }))
  expect(snapshotHtml(screens, {}, redirects)).toContain('data-targets="1 0"')
})

test("goes on past a screen that doesn't fit, and stops when none do", async () => {
  const large = new TooLarge()
  const some = vi.fn(async () => {}).mockRejectedValueOnce(large)
  const site = { "/": ["/a", "/b", "/c", "/d", "/e", "/f", "/g"], "/a": ["/a/more"], "/a/more": [] }
  const pages = { ...site, ...Object.fromEntries("bcdefg".split("").map((name) => ["/" + name, []])) }
  expect((await explore(pages, 100, some)).note).toBe("Left out 1 page that didn’t fit in 4 MiB: /a.")
  expect(some).toHaveBeenCalledTimes(8)
  const none = vi.fn(async () => Promise.reject(large))
  expect((await explore(pages, 100, none)).note).toBe(
    "Left out 4 pages that didn’t fit in 4 MiB: /a, /b, /a/more and 1 more. Stopped with 4 pages still to visit.",
  )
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
  await crawl(first, 1, new AbortController().signal, async () => true, append, source, vi.fn(), {})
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
