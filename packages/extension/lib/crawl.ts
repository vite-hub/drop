import { browser } from "wxt/browser"
import { isFirefox } from "./permissions"
import { readScreen, type Screen } from "./screen"

const MAX_PAGES = 40
const actions =
  /(?:^|[^a-z])(?:log[\s_-]?out|sign[\s_-]?out|delete|destroy|remove|revoke|unsubscribe|disconnect|send|submit|checkout|purchase|download|cerrar[\s_-]?sesi[oó]n|eliminar|borrar)(?:[^a-z]|$)/i

export function destinations(links: string[], origin: string, seen: Set<string>) {
  const pages: URL[] = []
  for (const link of links) {
    const url = new URL(link)
    if (url.origin !== origin || url.username || url.password || seen.has(url.pathname)) continue
    try {
      if (actions.test(decodeURIComponent(url.pathname + url.search + url.hash).replaceAll("+", " "))) continue
    } catch {
      continue
    }
    if (/^\/(?:api|auth|oauth)(?:\/|$)|\.(?:pdf|zip|gz|csv|json|xml|jpg|webp|png|svg|mp4)$/i.test(url.pathname))
      continue
    seen.add(url.pathname)
    pages.push(url)
  }
  return pages
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface SourceTab {
  windowId: number
  cookieStoreId?: string
}

export async function waitForPage(
  id: number,
  signal?: AbortSignal,
  cookieStoreId?: string,
  deadline = Date.now() + 12000,
) {
  while (Date.now() < deadline) {
    if (signal?.aborted) return
    const tab = await browser.tabs.get(id)
    if (tab.active) return
    if (cookieStoreId && (!("cookieStoreId" in tab) || tab.cookieStoreId !== cookieStoreId)) return
    if (tab.status === "complete" && !tab.pendingUrl && tab.url && tab.url !== "about:blank") return new URL(tab.url)
    await wait(150)
  }
}

async function visit(url: URL, signal: AbortSignal, { windowId, cookieStoreId }: SourceTab) {
  const { id } = await browser.tabs.create({
    url: url.href,
    active: false,
    windowId,
    ...(cookieStoreId ? { cookieStoreId } : {}),
  })
  if (id === undefined) return
  try {
    const deadline = Date.now() + 12000
    while (!signal.aborted && Date.now() < deadline) {
      const loaded = await waitForPage(id, signal, cookieStoreId, deadline)
      if (!loaded || loaded.origin !== url.origin || loaded.pathname !== url.pathname) return
      await wait(650)
      if (signal.aborted || (await browser.tabs.get(id)).active) return
      const [frame] = await browser.scripting.executeScript({
        target: { tabId: id },
        func: readScreen,
        args: [url.href, Date.now() < deadline - 1000],
      })
      if (frame?.result) return frame.result
    }
  } finally {
    const tab = await browser.tabs.get(id).catch(() => undefined)
    if (tab && !tab.active) await browser.tabs.remove(id).catch(() => undefined)
  }
}

export async function crawl(
  first: Screen,
  depth: number,
  signal: AbortSignal,
  canVisit: (url: URL) => Promise<boolean>,
  append: (screen: Screen) => Promise<void>,
  source: SourceTab,
) {
  if (isFirefox && !source.cookieStoreId) return "Couldn’t identify the Firefox container. Add screens manually."
  const { origin, pathname } = new URL(first.url)
  const seen = new Set([pathname])
  let links = first.links
  let visited = 1
  let missed = 0
  for (let level = 1; level <= depth && links.length && !signal.aborted; level++) {
    const pages = destinations(links, origin, seen)
    links = []
    for (let index = 0; index < pages.length && !signal.aborted; index += 2) {
      if (visited >= MAX_PAGES) return `Stopped at ${MAX_PAGES} pages.`
      const batch = pages.slice(index, index + Math.min(2, MAX_PAGES - visited))
      visited += batch.length
      const screens = await Promise.all(
        batch.map(async (url) => {
          if (!(await canVisit(url)) || signal.aborted) return
          return visit(url, signal, source).catch(() => undefined)
        }),
      )
      for (const screen of screens) {
        if (signal.aborted) return
        if (!screen) {
          missed++
          continue
        }
        await append(screen)
        links.push(...screen.links)
      }
    }
  }
  if (missed) return `Skipped ${missed} unavailable or out-of-scope ${missed === 1 ? "page" : "pages"}.`
}
