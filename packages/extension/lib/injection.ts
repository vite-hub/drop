import { browser, type Browser } from "wxt/browser"
import { OWN_COMMENTS } from "../../../shared/extension"
import { matchesContentOrigin } from "./deployment"
import type { Hand, InjectResult } from "./messages"
import { session } from "./storage"

export const REVIEW_SCRIPT = "/content-scripts/review.js"

export interface Policy {
  drop: string
  content?: string
}

export function blocked(url: string, policy: Policy): "drop" | "unsupported" | undefined {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return "unsupported"
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "unsupported"
  if (parsed.origin === policy.drop || matchesContentOrigin(parsed.origin, policy.content)) return "drop"
  return undefined
}

export async function probe(tabId: number) {
  try {
    const [result] = await browser.scripting.executeScript({ target: { tabId }, func: () => location.href })
    return typeof result?.result === "string" ? result.result : undefined
  } catch {
    return undefined
  }
}

export async function hasOwnComments(tabId: number) {
  try {
    const [result] = await browser.scripting.executeScript({
      target: { tabId },
      func: (selector: string) => document.querySelector(selector) !== null,
      args: [OWN_COMMENTS],
    })
    return result?.result === true
  } catch {
    return false
  }
}

// A route change in a single-page app fires the tab's "complete" again, on the same document. Its pill is still
// there, so the load leaves it as it is, folded or open.
async function mounted(tabId: number) {
  try {
    const [result] = await browser.scripting.executeScript({
      target: { tabId },
      func: () => globalThis.__dropExtension?.host?.isConnected === true,
    })
    return result?.result === true
  } catch {
    return false
  }
}

export async function openTabs() {
  return (await session.get("open")) ?? {}
}

export async function markClosed(tabId: number) {
  const { [String(tabId)]: _closed, ...rest } = await openTabs()
  await session.set("open", rest)
  await fold(tabId, false)
}

export async function folded(tabId: number) {
  return String(tabId) in ((await session.get("folded")) ?? {})
}

async function fold(tabId: number, on: boolean) {
  const { [String(tabId)]: _was, ...rest } = (await session.get("folded")) ?? {}
  await session.set("folded", on ? { ...rest, [String(tabId)]: true } : rest)
}

export async function markOpen(tabId: number, origin: string) {
  await fold(tabId, false)
  await session.set("open", { ...(await openTabs()), [String(tabId)]: origin })
}

export async function inject(
  tabId: number,
  policy: Policy,
  startFolded = false,
  expectedOrigin?: string,
): Promise<InjectResult> {
  const url = await probe(tabId)
  if (!url) return { ok: false, reason: "no-grant" }
  const reason = blocked(url, policy)
  if (reason) return { ok: false, reason: reason === "drop" ? "blocked" : "unsupported" }
  if (await hasOwnComments(tabId)) return { ok: false, reason: "blocked" }
  const origin = new URL(url).origin
  if (expectedOrigin !== undefined && origin !== expectedOrigin) return { ok: false, reason: "no-grant" }
  await fold(tabId, startFolded)
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [REVIEW_SCRIPT] })
  } catch (error) {
    return { ok: false, reason: "failed", error: error instanceof Error ? error.message : String(error) }
  }
  if (!startFolded) await markOpen(tabId, origin)
  return { ok: true, origin }
}

export interface Settings {
  hand: Hand
  kept: string[]
}

function originOf(url: string | undefined) {
  if (!url) return undefined
  try {
    return new URL(url).origin
  } catch {
    return undefined
  }
}

export async function onTabLoaded(
  tabId: number,
  tab: Pick<Browser.tabs.Tab, "url">,
  policy: Policy,
  settings: Settings,
) {
  const manual = (await openTabs())[String(tabId)]
  const origin = originOf(tab.url ?? (manual ? await probe(tabId) : undefined))
  const wasOpen = origin !== undefined && manual === origin
  if (manual && !wasOpen) await markClosed(tabId)
  const kept = origin !== undefined && settings.kept.includes(origin)
  const everywhere = async () =>
    settings.hand === "everywhere" &&
    origin !== undefined &&
    (await browser.permissions.contains({ origins: ["<all_urls>"] }))
  if (!wasOpen && !kept && !(await everywhere())) return undefined
  if (await mounted(tabId)) return undefined
  const result = await inject(tabId, policy, !wasOpen, origin)
  if (!result.ok) await markClosed(tabId)
  return result
}
