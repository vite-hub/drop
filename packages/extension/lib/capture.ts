import { browser } from "wxt/browser"
import { MAX_FILE_BYTES } from "../../../shared/quotas"
import { assetSource, fill, shrink, storedAsset, type Asset, type Files, type LoadedScreen } from "./assets"
import { crawl, MAX_PAGES, routerLinks, TooLarge, withFrames, type ReadTab } from "./crawl"
import { designTarget } from "./design-frame"
import { dropFor } from "./destinations"
import { readDrawings } from "./drawings"
import { linked } from "./oauth"
import type { MissingFiles } from "./messages"
import { hasOrigin, releaseSiteAccess } from "./permissions"
import { publishSnapshot } from "./publish-snapshot"
import { recordScenes } from "./scenes"
import { readScreen } from "./screen"
import { snapshotHtml, type SavedScreen } from "./snapshot"
import { session } from "./storage"

export interface Capture {
  origin: string
  drop: string
  connection: string
  screens: SavedScreen[]
  assets: Record<string, Asset>
  missing: string[]
  redirects: Record<string, string>
  running?: boolean
  error?: string
}

export async function captureInfo(capture: Capture) {
  const missing = new Map<string, MissingFiles>()
  for (const url of capture.missing) {
    const { origin } = new URL(url)
    const site = missing.get(origin) ?? { origin, count: 0, granted: await hasOrigin(origin) }
    missing.set(origin, { ...site, count: site.count + 1 })
  }
  return {
    missing: [...missing.values()],
    origin: capture.origin,
    drop: capture.drop,
    titles: capture.screens.map((screen) => screen.title),
    running: capture.running,
    error: capture.error,
  }
}

async function canRead(draft: Capture, url: URL) {
  if ((await linked(draft.drop))?.id !== draft.connection)
    throw new Error("The connected account changed. Start again.")
  return url.origin === draft.origin && (await dropFor(url)) === draft.drop
}

const key = (tabId: number) => `capture:${tabId}` as const
const assetKey = (tabId: number, url: string) => `asset:${tabId}:${url}` as const

async function updateDraft(tabId: number, draft: Capture, files: Files = {}) {
  const stored = Object.entries(files).map(([url, data]) => [assetKey(tabId, url), data])
  await session.save({ [key(tabId)]: draft, ...Object.fromEntries(stored) })
  notify(tabId)
}

function notify(tabId: number) {
  void browser.tabs.sendMessage(tabId, { type: "capture.changed" }, { frameId: 0 }).catch(() => undefined)
}

const readAsset = (tabId: number) => async (url: string) => (await session.get(assetKey(tabId, url))) ?? null

async function store(tabId: number, draft: Capture, screens: SavedScreen[], loaded: Files) {
  const urls = new Set(screens.flatMap((screen) => screen.assets))
  const assets = { ...draft.assets }
  const files: Files = {}
  for (const url of urls) {
    const data = loaded[url]
    if (url in assets || data === undefined) continue
    files[url] = data
    assets[url] = storedAsset(data)
  }
  const text = snapshotHtml(screens, Object.fromEntries(Object.keys(assets).map((url) => [url, ""])), draft.redirects)
  const room = MAX_FILE_BYTES - new Blob([text]).size
  const sizes = Object.values(assets)
  const fixed = sizes.reduce((sum, { size, passes }) => sum + (passes ? 0 : size), 0)
  const total = sizes.reduce((sum, { size }) => sum + size, 0)
  if (fixed > room || (await shrink(total - room, assets, files, readAsset(tabId))) > 0)
    throw new TooLarge("This screen would take the copy over 4 MiB.")
  const unread = new Set(screens.flatMap((screen) => screen.unread))
  const missing = [...urls].filter((url) => !(url in assets)).concat([...unread])
  const next = { ...draft, screens, assets, missing, error: undefined }
  await updateDraft(tabId, next, files)
  Object.assign(draft, next)
}

async function append(tabId: number, draft: Capture, { files, ...screen }: LoadedScreen) {
  if (!(await canRead(draft, new URL(screen.url))))
    throw new Error("Return to the original site and Drop account to continue.")
  const sheets = new Map(draft.screens.flatMap((item) => item.css).map((css, index) => [css, index]))
  const css: string[] = []
  const styles = screen.css.map((sheet) => {
    const index = sheets.get(sheet)
    if (index !== undefined) return index
    css.push(sheet)
    sheets.set(sheet, sheets.size)
    return sheets.size - 1
  })
  await store(tabId, draft, [...draft.screens, { ...screen, css, styles }], files)
  await browser.action.setBadgeText({ tabId, text: String(draft.screens.length) })
}

const pending = new Map<number, Promise<unknown>>()

async function inOrder<T>(tabId: number, task: () => Promise<T>) {
  const next = (pending.get(tabId) ?? Promise.resolve()).then(task, task)
  pending.set(tabId, next)
  try {
    return await next
  } finally {
    if (pending.get(tabId) === next) pending.delete(tabId)
  }
}

const scans = new Map<number, AbortController>()

export function captureScreen(
  tabId: number,
  origin: string,
  drop: string,
  depth = 0,
  temporary = false,
  design?: string,
) {
  const controller = new AbortController()
  if (depth) scans.set(tabId, controller)
  const started = Promise.withResolvers<void>()
  void inOrder(tabId, async () => {
    try {
      const link = await linked(drop)
      if (!link?.email) throw new Error("Connect to Drop first.")
      const draft: Capture = (await session.get(key(tabId))) ?? {
        origin,
        drop,
        connection: link.id,
        screens: [],
        assets: {},
        missing: [],
        redirects: {},
      }
      const source = await browser.tabs.get(tabId)
      const { url } = source
      if (!url || draft.drop !== drop || !(await canRead(draft, new URL(url))))
        throw new Error("Return to the original site and Drop account to continue.")
      const files = assetSource(ownCookies(source), controller.signal)
      const read: ReadTab = async (id, page, loading = false) => {
        const frameTarget = design ? await designTarget(id, design) : undefined
        const target = { tabId: id, frameIds: frameTarget?.frameIds }
        const look = async () => {
          const [frame] = await browser.scripting.executeScript({
            target,
            func: readScreen,
            args: [frameTarget?.url ?? page, loading],
          })
          return frame?.result
        }
        await browser.scripting.executeScript({ target, func: recordScenes })
        let screen = await look()
        if (screen && frameTarget) {
          screen.url = page
          screen.links = []
          if (screen.unpainted) screen.unread.push(page)
        } else if (screen?.unpainted && id === tabId) {
          const lost = await readDrawings(id, source.windowId, screen.unpainted)
          screen = await look()
          if (lost) screen?.unread.push(page)
        }
        return screen && fill(screen, files.from(id, frameTarget?.frameIds), (asset) => asset in draft.assets)
      }
      const add = async (screen: LoadedScreen) => {
        await append(tabId, draft, screen)
        files.forget(Object.keys(draft.assets))
      }
      const first = await read(tabId, url)
      if (!first) throw new Error("Couldn't capture this screen. Try again when it has loaded.")
      draft.running = !design && depth > 0
      await add(first)
      started.resolve()
      if (!draft.running) return
      try {
        const { signal } = controller
        const links = [...first.links]
        if (depth === MAX_PAGES) {
          const [frame] = await browser.scripting.executeScript({ target: { tabId }, world: "MAIN", func: routerLinks })
          links.push(...(frame?.result ?? []))
        }
        const canVisit = (page: URL) => canRead(draft, page)
        const note = await withFrames(origin, () =>
          crawl({ ...first, links }, depth, signal, canVisit, add, source, read, draft.redirects),
        )
        if (draft.missing.length && !signal.aborted)
          await getMissing(tabId, draft, assetSource(ownCookies(source), signal)).catch(() => undefined)
        draft.error = note
      } catch (error) {
        draft.error = error instanceof Error ? error.message : String(error)
      }
      draft.running = false
      await updateDraft(tabId, draft)
    } catch (error) {
      started.reject(error)
    } finally {
      if (scans.get(tabId) === controller) scans.delete(tabId)
      if (temporary) await releaseSiteAccess(design ?? origin)
    }
  })
  return started.promise
}

export function stopCapture(tabId: number) {
  scans.get(tabId)?.abort()
  return pending.get(tabId)
}

function ownCookies(tab: { incognito?: boolean; cookieStoreId?: string }) {
  return !tab.incognito && (tab.cookieStoreId ?? "firefox-default") === "firefox-default"
}

async function getMissing(tabId: number, draft: Capture, source: ReturnType<typeof assetSource>) {
  const screens: SavedScreen[] = []
  const loaded: Files = {}
  const text = draft.screens.map(({ html }) => html).join("")
  for (const saved of draft.screens) {
    const { files, ...screen } = await fill(saved, source.from(), (url) => url in draft.assets, text)
    screens.push(screen)
    Object.assign(loaded, files)
  }
  await store(tabId, draft, screens, loaded)
}

export function recoverFiles(tabId: number, temporary: string[]) {
  return inOrder(tabId, async () => {
    try {
      const draft = await session.get(key(tabId))
      if (!draft) throw new Error("Start a capture first.")
      await getMissing(tabId, draft, assetSource(ownCookies(await browser.tabs.get(tabId))))
      const { length } = draft.missing
      if (length)
        await updateDraft(tabId, { ...draft, error: `Couldn’t get ${length} ${length === 1 ? "file" : "files"}.` })
    } finally {
      for (const origin of temporary) await releaseSiteAccess(origin)
    }
  })
}

async function removeDraft(tabId: number) {
  const draft = await session.get(key(tabId))
  await session.remove([key(tabId), ...Object.keys(draft?.assets ?? {}).map((url) => assetKey(tabId, url))])
}

async function clearCapture(tabId: number) {
  await removeDraft(tabId)
  notify(tabId)
  await browser.action.setBadgeText({ tabId, text: "" })
}

export function discardCapture(tabId: number, closed = false) {
  scans.get(tabId)?.abort()
  return inOrder(tabId, () => (closed ? removeDraft(tabId) : clearCapture(tabId)))
}

export function saveCapture(tabId: number, count: number) {
  return inOrder(tabId, async () => {
    const draft = await session.get(key(tabId))
    if (!draft) throw new Error("Start a capture first.")
    if (draft.screens.length !== count) throw new Error("The screen list changed. Check it before saving.")
    const link = await linked(draft.drop)
    if (!link?.email || link.id !== draft.connection) throw new Error("The connected account changed. Start again.")
    const files: Files = {}
    for (const url of Object.keys(draft.assets)) files[url] = (await readAsset(tabId)(url))!
    await publishSnapshot(draft.drop, link.email, draft.screens, snapshotHtml(draft.screens, files, draft.redirects))
    await clearCapture(tabId)
  })
}
