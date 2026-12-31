import { browser } from "wxt/browser"
import { captureInfo, captureScreen, discardCapture, recoverFiles, saveCapture, stopCapture } from "./capture"
import { checkDrop, currentDrop, DEFAULT_DROP, deployments, remember, type DropCheck } from "./deployment"
import { designFrame } from "./design-frame"
import { destination, dropFor, ruleAddress, toolbarDestination } from "./destinations"
import {
  blocked,
  folded,
  hasOwnComments,
  inject,
  markClosed,
  markOpen,
  onTabLoaded,
  probe,
  type Policy,
} from "./injection"
import type { Hand, LinkProblem, LinkResult, SiteState, State } from "./messages"
import { host, start } from "./host"
import { pageComment } from "./native-comment"
import { siteIndex } from "./notes"
import { syncMarker } from "./marker"
import { link, linked, links, setDeployment, unlink } from "./oauth"
import { allowOrigin, hasOrigin, isFirefox, releaseSiteAccess } from "./permissions"
import { listen, type ContentHandlers, type PageHandlers } from "./router"
import { local, session, trustedOnly } from "./storage"

const MENU_ID = "drop-comment"
const ALL_SITES = "<all_urls>"

async function policy(): Promise<Policy> {
  const [home, ...others] = await deployments()
  return { ...home!, others }
}

async function settings() {
  const hand: Hand = (await local.get("hand")) ?? "press"
  return { hand, kept: (await local.get("kept")) ?? [] }
}

function siteOrigin(input: string) {
  try {
    const url = new URL(input)
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
    return url.origin === input ? url.origin : undefined
  } catch {
    return undefined
  }
}

async function siteState(tabId: number, kept: string[]): Promise<SiteState | undefined> {
  const tab = await browser.tabs.get(tabId).catch(() => undefined)
  const url = tab?.url ?? (await probe(tabId))
  if (!url) return undefined
  const parsed = URL.parse(url)
  if (!parsed) return undefined
  const { origin, pathname } = parsed
  const reason = blocked(url, await policy()) ?? ((await hasOwnComments(tabId)) ? "own" : undefined)
  const design =
    reason === "drop" || reason === "own" ? (await designFrame(tabId).catch(() => null))?.origin : undefined
  return {
    origin,
    design,
    granted: reason !== "unsupported" ? await hasOrigin(design ?? origin) : false,
    page: origin + pathname,
    kept: kept.includes(origin),
    ...(reason ? { blocked: reason } : {}),
  }
}

async function state(tabId?: number, selected?: string): Promise<State> {
  const { hand, kept } = await settings()
  const site = tabId === undefined ? undefined : await siteState(tabId, kept)
  const rules = (await local.get("rules")) ?? {}
  const accounts = await links()
  const drops = (await deployments()).map(({ drop, name }) => {
    const account = accounts[drop]
    return { drop, dropName: name, account: account && { name: account.name, email: account.email } }
  })
  const home = drops[0]!
  if (site && site.blocked !== "unsupported") {
    const resolved = destination(new URL(site.page), rules, home.drop)
    selected = resolved.drop
    if (resolved.match !== site.origin) site.pattern = resolved.match
  }
  const active = drops.find(({ drop }) => drop === selected) ?? home
  const draft = tabId === undefined ? undefined : await session.get(`capture:${tabId}`)
  return { ...active, drops, rules, hand, kept, site, capture: draft && (await captureInfo(draft)) }
}

async function notifyTabs() {
  const tabs = await browser.tabs.query({})
  for (const { id } of tabs) {
    if (id !== undefined)
      void browser.tabs.sendMessage(id, { type: "pill.rules" }, { frameId: 0 }).catch(() => undefined)
  }
}

const CHECK_ERRORS: Record<Extract<DropCheck, { ok: false }>["error"], string> = {
  "invalid-address": "That isn't a Drop address. Use https://, or http:// on this computer.",
  unreachable: "Couldn't reach that address.",
  "not-a-drop": "That address answered, but it isn't a Drop.",
  outdated: "This Drop needs an update before the extension works.",
  redirects: "That address sends visitors to another one. Use the address your Drop shows.",
  elsewhere: "That Drop lives at another address. Use the address your Drop shows.",
  "server-error": "That Drop has a problem right now. Try again later.",
}

async function checkedDrop(drop: string) {
  const checked = await checkDrop(drop)
  if (!checked.ok) throw new Error(CHECK_ERRORS[checked.error])
  return checked
}

const replaced = new Set<number>()
let latest: { drop: string; result: Promise<LinkResult> } | undefined

async function closeSignIn() {
  const id = await session.get("signIn")
  if (id === undefined) return
  await session.remove("signIn")
  replaced.add(id)
  await browser.windows.remove(id).catch(() => undefined)
}

async function connect({ drop: address }: { drop?: string }) {
  const drop = address ?? (await currentDrop())
  latest = { drop, result: signIn(drop) }
  return latest.result
}

async function signIn(drop: string): Promise<LinkResult> {
  let ended: LinkProblem | undefined
  let opened: number | undefined
  const launch = async (url: string) => {
    const asked = new URL(url)
    const attempt = asked.searchParams.get("state")
    const matchesAttempt = (address?: string) => {
      if (!address || !URL.canParse(address)) return false
      const shown = new URL(address)
      return shown.origin === asked.origin && shown.searchParams.get("state") === attempt
    }
    const watch = (tab: { url?: string; pendingUrl?: string; windowId?: number }) => {
      if (tab.windowId === undefined || (!matchesAttempt(tab.url) && !matchesAttempt(tab.pendingUrl))) return
      opened = tab.windowId
      void session.set("signIn", opened)
    }
    const updated = (_id: number, _change: unknown, tab: Parameters<typeof watch>[0]) => watch(tab)
    browser.tabs.onCreated.addListener(watch)
    browser.tabs.onUpdated.addListener(updated)
    try {
      const returned = await browser.identity.launchWebAuthFlow({ url, interactive: true })
      if (!returned) ended = "closed"
      else if (new URL(returned).searchParams.get("error") === "access_denied") ended = "denied"
      return returned
    } catch (error) {
      if (error instanceof Error && /did not approve|cancel/i.test(error.message)) ended = "closed"
      else if (error instanceof Error && /only one web auth flow/i.test(error.message)) ended = "open"
      throw error
    } finally {
      browser.tabs.onCreated.removeListener(watch)
      browser.tabs.onUpdated.removeListener(updated)
      if (opened !== undefined && (await session.get("signIn")) === opened) await session.remove("signIn")
    }
  }
  try {
    await closeSignIn()
    await link(drop, { launch, redirectUri: browser.identity.getRedirectURL() })
  } catch (error) {
    if (opened !== undefined && replaced.delete(opened) && latest?.drop === drop) return latest.result
    const detail = error instanceof Error ? error.message : String(error)
    return { ok: false, problem: ended ?? "failed", detail, state: await state(undefined, drop) }
  }
  if (!(await deployments()).some((item) => item.drop === drop && item.name)) {
    const checked = await checkDrop(drop)
    if (checked.ok && (await linked(drop))) await remember(checked)
  }
  void refreshIndex(drop)
  await syncMarker()
  return { ok: true, state: await state(undefined, drop) }
}

const pageHandlers: PageHandlers = {
  async "state.get"({ tabId }) {
    const current = await state(tabId)
    if (current.site && !current.site.blocked) void refreshIndex(current.drop)
    return current
  },
  "deployment.check": ({ drop }) => checkDrop(drop),
  async "deployment.add"({ drop }) {
    if (drop === DEFAULT_DROP) await remember({ drop })
    else await remember(await checkedDrop(drop))
    await syncMarker()
    return state()
  },
  async "deployment.set"({ drop }) {
    const known = (await deployments()).some((item) => item.drop === drop)
    const checked = known ? undefined : await checkedDrop(drop)
    await setDeployment(checked?.drop ?? drop)
    if (checked) await remember(checked)
    await syncMarker()
    await notifyTabs()
    return state()
  },
  async "deployment.reset"() {
    await setDeployment()
    await syncMarker()
    await notifyTabs()
    return state()
  },
  async "deployment.remove"({ drop }) {
    if (drop === (await currentDrop()) || (await linked(drop))) throw new Error("Disconnect this Drop first.")
    if (Object.values((await local.get("rules")) ?? {}).includes(drop))
      throw new Error("Remove this Drop’s rules first.")
    await local.set(
      "drops",
      (await deployments()).filter((item) => item.drop !== drop),
    )
    await syncMarker()
    return state()
  },
  async "rule.set"({ address, drop, tabId }) {
    const key = ruleAddress(address)
    if (!key) throw new Error("Enter an HTTPS site or page, or a domain like *.example.org.")
    const rules = (await local.get("rules")) ?? {}
    if (drop) {
      if (!(await deployments()).some((item) => item.drop === drop)) throw new Error("Add this Drop first.")
      rules[key] = drop
    } else delete rules[key]
    await local.set("rules", rules)
    await notifyTabs()
    return state(tabId)
  },
  "link.start": connect,
  async "link.remove"({ drop }) {
    await unlink({ drop })
    await syncMarker()
    return state()
  },
  async "hand.set"({ hand, tabId }) {
    if (hand === "everywhere" && !(await browser.permissions.contains({ origins: [ALL_SITES] })))
      throw new Error("Allow Drop on every site first.")
    if (hand === "press") await browser.permissions.remove({ origins: [ALL_SITES] })
    await local.set("hand", hand)
    if (hand === "everywhere") void refreshIndex()
    return state(tabId)
  },
  async "site.keep"({ origin: input, keep, tabId }) {
    const origin = siteOrigin(input)
    if (!origin) throw new Error("That isn't a site Drop can run on.")
    if (keep) {
      const granted = isFirefox ? await hasOrigin(origin) : await allowOrigin(origin)
      if (!granted) throw new Error("Site access denied. Turn this on again and choose Allow in your browser.")
    }
    const { kept } = await settings()
    if (keep) {
      if (!kept.includes(origin)) await local.set("kept", [...kept, origin])
      return state(tabId)
    }
    const rest = kept.filter((item) => item !== origin)
    await local.set("kept", rest)
    await releaseSiteAccess(origin)
    return state(tabId)
  },
  async "capture.add"({ tabId, origin, drop, depth, temporary, design }) {
    await captureScreen(tabId, origin, drop, depth, temporary, design)
    return state(tabId)
  },
  async "capture.stop"({ tabId }) {
    await stopCapture(tabId)
    return state(tabId)
  },
  async "capture.recover"({ tabId, temporary }) {
    await recoverFiles(tabId, temporary)
    return state(tabId)
  },
  async "capture.discard"({ tabId }) {
    await discardCapture(tabId)
    return state(tabId)
  },
  async "capture.save"({ tabId, count }) {
    await saveCapture(tabId, count)
    return state(tabId)
  },
  async "tab.inject"({ tabId }) {
    return inject(tabId, await policy(), false)
  },
}

const contentHandlers: ContentHandlers = {
  async "capture.progress"(_payload, { tabId, origin, url }) {
    const draft = await session.get(`capture:${tabId}`)
    if (!draft || origin !== draft.origin || (await dropFor(url)) !== draft.drop) return null
    const { titles, running, error } = await captureInfo(draft)
    return { titles, running, error, missing: draft.missing.length }
  },
  async "pill.closed"(_payload, { tabId }) {
    await markClosed(tabId)
    return null
  },
  "destination.get": (_payload, { url }) => toolbarDestination(url),
  async "notes.targets"(_payload, { origin, url, tabId }) {
    const { drop, pages } = await toolbarDestination(url)
    const result = await start(origin, await policy(), { drop, collapsed: await folded(tabId) })
    return { ...result, pages }
  },
  "review.host": ({ request, binding }, from) => host(request, from, binding),
}

async function refreshIndex(drop?: string) {
  const account = await linked(drop)
  if (account) await siteIndex({ fresh: true, expected: account.id }).catch(() => undefined)
}

async function press(tabId: number) {
  const url = await probe(tabId)
  const rules = await policy()
  if (!url) return
  const reason = blocked(url, rules)
  if (reason === "unsupported") return
  if (reason || (await hasOwnComments(tabId))) {
    await pageComment(tabId, true)
    return
  }
  void refreshIndex(await dropFor(new URL(url)))
  const shown = await browser.tabs.sendMessage(tabId, { type: "pill.toggle" }, { frameId: 0 }).catch(() => undefined)
  if (shown !== undefined) {
    if (shown) await markOpen(tabId, new URL(url).origin)
    return
  }
  await inject(tabId, rules, false)
}

export function startBackground() {
  void trustedOnly()
  listen({ page: pageHandlers, content: contentHandlers })

  browser.runtime.onStartup.addListener(() => void syncMarker())

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    void syncMarker()
    await browser.contextMenus.removeAll()
    browser.contextMenus.create({
      id: MENU_ID,
      title: "Comment with Drop",
      contexts: ["page", "selection", "image", "link"],
      documentUrlPatterns: ["https://*/*", "http://*/*"],
    })
    if (reason === "install" && !(await local.get("welcomed"))) {
      await local.set("welcomed", true)
      await browser.tabs.create({ url: browser.runtime.getURL("/welcome.html") })
    }
  })

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_ID && tab?.id !== undefined) void press(tab.id)
  })

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === "toggle-pill" && tab?.id !== undefined) void press(tab.id)
  })

  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status !== "complete") return
    void (async () => onTabLoaded(tabId, tab, await policy(), await settings()))()
  })

  browser.tabs.onRemoved.addListener((tabId) => {
    void discardCapture(tabId, true)
    void markClosed(tabId)
  })
}
