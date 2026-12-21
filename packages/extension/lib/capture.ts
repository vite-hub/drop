import { browser } from "wxt/browser"
import { crawl } from "./crawl"
import { dropFor } from "./destinations"
import { linked } from "./oauth"
import { releaseSiteAccess } from "./permissions"
import { publishSnapshot, snapshotFile } from "./publish-snapshot"
import { readScreen, type Screen } from "./screen"
import type { SavedScreen } from "./snapshot"
import { session } from "./storage"

export interface Capture {
  origin: string
  drop: string
  connection: string
  screens: SavedScreen[]
  running?: boolean
  error?: string
}

export function captureInfo(capture: Capture) {
  return {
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

async function updateDraft(tabId: number, draft?: Capture) {
  if (draft) await session.set(key(tabId), draft)
  else await session.remove(key(tabId))
  void browser.tabs.sendMessage(tabId, { type: "capture.changed" }, { frameId: 0 }).catch(() => undefined)
}

async function append(tabId: number, draft: Capture, screen: Screen) {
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
  const screens = [...draft.screens, { ...screen, css, styles }]
  snapshotFile(screens)
  await updateDraft(tabId, { ...draft, screens, error: undefined })
  draft.screens = screens
  await browser.action.setBadgeText({ tabId, text: String(screens.length) })
}

const key = (tabId: number) => `capture:${tabId}` as const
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

export function captureScreen(tabId: number, origin: string, drop: string, depth = 0, temporary = false) {
  const controller = new AbortController()
  if (depth) scans.set(tabId, controller)
  const started = Promise.withResolvers<void>()
  void inOrder(tabId, async () => {
    try {
      const link = await linked(drop)
      if (!link?.email) throw new Error("Connect to Drop first.")
      const draft: Capture = (await session.get(key(tabId))) ?? { origin, drop, connection: link.id, screens: [] }
      const source = await browser.tabs.get(tabId)
      const { url } = source
      if (!url || draft.drop !== drop || !(await canRead(draft, new URL(url))))
        throw new Error("Return to the original site and Drop account to continue.")
      const [frame] = await browser.scripting.executeScript({ target: { tabId }, func: readScreen, args: [url] })
      if (!frame?.result) throw new Error("Couldn't capture this screen. Try again when it has loaded.")
      const first = frame.result
      draft.running = depth > 0
      await append(tabId, draft, first)
      started.resolve()
      if (!draft.running) return
      try {
        draft.error = await crawl(
          first,
          depth,
          controller.signal,
          (page) => canRead(draft, page),
          (screen) => append(tabId, draft, screen),
          source,
        )
      } catch (error) {
        draft.error = error instanceof Error ? error.message : String(error)
      }
      draft.running = false
      await updateDraft(tabId, draft)
    } catch (error) {
      started.reject(error)
    } finally {
      if (scans.get(tabId) === controller) scans.delete(tabId)
      if (temporary) await releaseSiteAccess(origin)
    }
  })
  return started.promise
}

export function stopCapture(tabId: number) {
  scans.get(tabId)?.abort()
  return pending.get(tabId)
}

async function clearCapture(tabId: number) {
  await updateDraft(tabId)
  await browser.action.setBadgeText({ tabId, text: "" })
}

export function discardCapture(tabId: number, closed = false) {
  scans.get(tabId)?.abort()
  return inOrder(tabId, () => (closed ? session.remove(key(tabId)) : clearCapture(tabId)))
}

export function saveCapture(tabId: number, count: number) {
  return inOrder(tabId, async () => {
    const draft = await session.get(key(tabId))
    if (!draft) throw new Error("Start a capture first.")
    if (draft.screens.length !== count) throw new Error("The screen list changed. Check it before saving.")
    const link = await linked(draft.drop)
    if (!link?.email || link.id !== draft.connection) throw new Error("The connected account changed. Start again.")
    await publishSnapshot(draft.drop, link.email, draft.screens)
    await clearCapture(tabId)
  })
}
