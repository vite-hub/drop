import { browser, type Browser } from "wxt/browser"
import { OWN_COMMENTS } from "../../../shared/extension"
import { matchesContentOrigin } from "./deployment"
import type { Hand, InjectResult } from "./messages"
import { session, type Deployment } from "./storage"

export const REVIEW_SCRIPT = "/content-scripts/review.js"

export interface Policy {
  drop: string
  content?: string
  others?: Deployment[]
}

export function blocked(url: string, policy: Policy): "drop" | "unsupported" | undefined {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return "unsupported"
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "unsupported"
  if (
    [policy, ...(policy.others ?? [])].some(
      ({ drop, content }) => parsed.origin === drop || matchesContentOrigin(parsed.origin, content),
    )
  )
    return "drop"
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

async function hasMountedPill(tabId: number) {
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

export function openOrigin(tabId: number) {
  return session.get(`open:${tabId}`)
}

export async function markClosed(tabId: number) {
  await session.remove(`open:${tabId}`)
  await fold(tabId, false)
}

export async function folded(tabId: number) {
  return (await session.get(`folded:${tabId}`)) ?? false
}

function fold(tabId: number, on: boolean) {
  return on ? session.set(`folded:${tabId}`, true) : session.remove(`folded:${tabId}`)
}

export async function markOpen(tabId: number, origin: string) {
  await fold(tabId, false)
  await session.set(`open:${tabId}`, origin)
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
  const manual = await openOrigin(tabId)
  const origin = originOf(tab.url ?? (manual ? await probe(tabId) : undefined))
  const wasOpen = origin !== undefined && manual === origin
  if (manual && !wasOpen) await markClosed(tabId)
  const kept = origin !== undefined && settings.kept.includes(origin)
  const everywhere = async () =>
    settings.hand === "everywhere" &&
    origin !== undefined &&
    (await browser.permissions.contains({ origins: ["<all_urls>"] }))
  if (!wasOpen && !kept && !(await everywhere())) return undefined
  if (await hasMountedPill(tabId)) return undefined
  const result = await inject(tabId, policy, !wasOpen, origin)
  if (!result.ok) await markClosed(tabId)
  return result
}
