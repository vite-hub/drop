import { browser } from "wxt/browser"
import { deployments, originPattern } from "./deployment"

export const MARKER_ID = "drop-marker"
export const MARKER_SCRIPT = "/content-scripts/marker.js"

async function sync() {
  const patterns = new Set((await deployments()).map(({ drop }) => originPattern(drop)))
  const matches: string[] = []
  for (const pattern of patterns) if (await browser.permissions.contains({ origins: [pattern] })) matches.push(pattern)
  const registered = await browser.scripting.getRegisteredContentScripts({ ids: [MARKER_ID] })
  if (registered.length) await browser.scripting.unregisterContentScripts({ ids: [MARKER_ID] })
  if (!matches.length) return null
  await browser.scripting.registerContentScripts([
    {
      id: MARKER_ID,
      matches,
      js: [MARKER_SCRIPT],
      runAt: "document_start",
      persistAcrossSessions: false,
    },
  ])
  const tabs = await browser.tabs.query({ url: matches }).catch(() => [])
  for (const tab of tabs) {
    if (tab.id === undefined) continue
    await browser.scripting.executeScript({ target: { tabId: tab.id }, files: [MARKER_SCRIPT] }).catch(() => undefined)
  }
  return matches
}

let queue: Promise<string[] | null> = Promise.resolve(null)

export function syncMarker() {
  queue = queue.then(sync).catch(() => null)
  return queue
}
