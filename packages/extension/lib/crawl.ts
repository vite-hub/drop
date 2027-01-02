import { browser } from "wxt/browser"
import { originPattern } from "./deployment"
import { isFirefox } from "./permissions"
import type { LoadedScreen } from "./assets"
import { pageOf, type Screen } from "./screen"

export const MAX_PAGES = 100
const MAX_MISFITS = 3
const actions =
  /(?:^|[^a-z])(?:log[\s_-]?out|sign[\s_-]?out|delete|destroy|remove|revoke|unsubscribe|disconnect|send|submit|checkout|purchase|download|cerrar[\s_-]?sesi[oó]n|eliminar|borrar)(?:[^a-z]|$)/i

export function destinations(links: string[], origin: string, seen: Set<string>) {
  const pages: URL[] = []
  for (const link of links) {
    const url = new URL(link)
    if (url.origin !== origin || url.username || url.password || seen.has(pageOf(link))) continue
    try {
      if (actions.test(decodeURIComponent(url.pathname + url.search + url.hash).replaceAll("+", " "))) continue
    } catch {
      continue
    }
    if (
      /^\/(?:api|auth|oauth)(?:\/|$)|\.(?:pdf|zip|gz|dmg|exe|csv|md|txt|xlsx?|docx?|json|xml|rss|ics|jpe?g|gif|webp|avif|png|svg|ico|mp[34]|webm)$/i.test(
        url.pathname,
      )
    )
      continue
    seen.add(pageOf(link))
    pages.push(url)
  }
  return pages
}

export class TooLarge extends Error {}

export function routerLinks() {
  interface Router {
    getRoutes(): { path: string; redirect?: unknown }[]
    resolve(path: string): { href: string }
  }
  type Mounted = Element & { __vue_app__?: { config: { globalProperties: { $router?: Router } } } }
  const links: string[] = []
  for (const el of document.querySelectorAll<Mounted>("body, body *")) {
    const router = el.__vue_app__?.config.globalProperties.$router
    for (const { path, redirect } of router?.getRoutes() ?? [])
      if (!redirect && !/[:*(]/.test(path)) links.push(new URL(router!.resolve(path).href, location.href).href)
  }
  return links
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
    if (cookieStoreId && (!("cookieStoreId" in tab) || tab.cookieStoreId !== cookieStoreId)) return
    if (tab.status === "complete" && !tab.pendingUrl && tab.url && tab.url !== "about:blank") return new URL(tab.url)
    await wait(150)
  }
}

function nextFrame() {
  document.dispatchEvent(new Event("drop-frame"))
  for (const animation of document.getAnimations()) {
    const endless = animation.effect?.getComputedTiming().endTime === Infinity
    if (animation.playState === "running" && animation.timeline === document.timeline && !endless) animation.finish()
  }
}

async function settle(tabId: number) {
  for (const end = Date.now() + 650; Date.now() < end; await wait(50))
    await browser.scripting.executeScript({ target: { tabId }, func: nextFrame })
}

export async function withFrames<T>(origin: string, task: () => Promise<T>) {
  const id = `frames-${crypto.randomUUID()}`
  await browser.scripting.registerContentScripts([
    {
      id,
      matches: [originPattern(origin)],
      js: ["/content-scripts/frames.js"],
      world: "MAIN",
      runAt: "document_start",
      persistAcrossSessions: false,
    },
  ])
  try {
    return await task()
  } finally {
    await browser.scripting.unregisterContentScripts({ ids: [id] })
  }
}

export type ReadTab = (tabId: number, url: string, loading?: boolean) => Promise<LoadedScreen | null | undefined>

async function visit(
  url: URL,
  signal: AbortSignal,
  { windowId, cookieStoreId }: SourceTab,
  read: ReadTab,
  follow: (to: URL) => Promise<boolean>,
) {
  const { id } = await browser.tabs.create({
    url: url.href,
    active: false,
    windowId,
    ...(cookieStoreId ? { cookieStoreId } : {}),
  })
  if (id === undefined) return
  const stopped = new Promise<undefined>((resolve) => signal.addEventListener("abort", () => resolve(undefined)))
  let page = pageOf(url.href)
  try {
    const deadline = Date.now() + 12000
    while (!signal.aborted && Date.now() < deadline) {
      const loaded = await waitForPage(id, signal, cookieStoreId, deadline)
      if (!loaded || loaded.origin !== url.origin) return
      if (pageOf(loaded.href) !== page) {
        if (!(await follow(loaded))) return "elsewhere"
        page = pageOf(loaded.href)
      }
      await settle(id)
      if (signal.aborted || (await browser.tabs.get(id)).active) return
      const screen = await Promise.race([read(id, loaded.href, Date.now() < deadline - 1000), stopped])
      if (!screen) continue
      const captured = new URL(screen.url)
      if (captured.origin !== url.origin) return
      if (pageOf(captured.href) !== page && !(await follow(captured))) return "elsewhere"
      return screen
    }
  } finally {
    const tab = await browser.tabs.get(id).catch(() => undefined)
    if (tab && !tab.active) await browser.tabs.remove(id).catch(() => undefined)
  }
}

const pages = (amount: number) => `${amount} ${amount === 1 ? "page" : "pages"}`

function named(urls: URL[]) {
  const names = urls.slice(0, 3).map(({ href }) => pageOf(href))
  return names.join(", ") + (urls.length > names.length ? ` and ${urls.length - names.length} more` : "")
}

function family(url: URL) {
  const id = /^\d+$|^(?=.*\d)[\da-f-]{8,}$|^(?=.*\d)\w{10,}$/i
  const parts = pageOf(url.href).split("/").slice(0, -1)
  return parts.map((part) => (id.test(part) ? ":id" : part)).join("/")
}

export async function crawl(
  first: Screen,
  depth: number,
  signal: AbortSignal,
  canVisit: (url: URL) => Promise<boolean>,
  append: (screen: LoadedScreen) => Promise<void>,
  source: SourceTab,
  read: ReadTab,
  redirects: Record<string, string>,
) {
  if (isFirefox && !source.cookieStoreId) return "Couldn’t identify the Firefox container. Add screens manually."
  const { origin } = new URL(first.url)
  const seen = new Set([pageOf(first.url)])
  const visits = new Map<string, number>()
  const queue: { url: URL; level: number; section: string }[] = []
  const enqueue = ({ links, excluded }: Screen, level: number) => {
    if (excluded?.length) {
      const blocked = new Set(excluded.map(pageOf))
      for (const page of blocked) seen.add(page)
      for (let i = queue.length - 1; i >= 0; i--) if (blocked.has(pageOf(queue[i]!.url.href))) queue.splice(i, 1)
    }
    if (level <= depth)
      for (const url of destinations(links, origin, seen))
        queue.push({ url, level, section: depth < MAX_PAGES ? "" : family(url) })
  }
  const count = (section: string) => visits.get(section) ?? 0
  const next = () => {
    queue.sort((a, b) =>
      depth < MAX_PAGES ? a.level - b.level : count(a.section) - count(b.section) || a.level - b.level,
    )
    const page = queue.shift()
    if (page) visits.set(page.section, count(page.section) + 1)
    return page
  }
  enqueue(first, 1)
  let visited = 1
  const missed: URL[] = []
  let misfits = 0
  const large: URL[] = []
  while (queue.length && visited < MAX_PAGES && misfits < MAX_MISFITS && !signal.aborted) {
    const batch = [next(), visited + 1 < MAX_PAGES ? next() : undefined].filter((page) => page !== undefined)
    visited += batch.length
    const screens = await Promise.all(
      batch.map(async ({ url }) => {
        if (!(await canVisit(url)) || signal.aborted) return
        return visit(url, signal, source, read, async (to) => {
          const page = pageOf(to.href)
          redirects[pageOf(url.href)] = page
          return destinations([to.href], origin, seen).length > 0 && (await canVisit(to))
        }).catch(() => undefined)
      }),
    )
    for (const [index, screen] of screens.entries()) {
      if (signal.aborted) return
      if (screen === "elsewhere") continue
      if (!screen) {
        missed.push(batch[index]!.url)
        continue
      }
      enqueue(screen, batch[index]!.level + 1)
      try {
        await append(screen)
        misfits = 0
      } catch (error) {
        if (!(error instanceof TooLarge)) throw error
        misfits++
        large.push(batch[index]!.url)
      }
    }
  }
  if (signal.aborted) return
  const notes = [
    queue.length && visited >= MAX_PAGES && `Stopped at ${MAX_PAGES} pages, with ${queue.length} more found.`,
    large.length && `Left out ${pages(large.length)} that didn’t fit in 4 MiB: ${named(large)}.`,
    queue.length && misfits >= MAX_MISFITS && `Stopped with ${pages(queue.length)} still to visit.`,
    missed.length && `Skipped ${pages(missed.length)} that didn’t load or belong to another Drop: ${named(missed)}.`,
  ]
  return notes.filter(Boolean).join(" ") || undefined
}
