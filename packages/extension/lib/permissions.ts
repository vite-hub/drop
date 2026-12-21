import { browser } from "wxt/browser"
import { deployments, originPattern } from "./deployment"
import { local } from "./storage"

export const isFirefox = browser.runtime.getURL("/").startsWith("moz-extension:")

export function allowOrigin(origin: string) {
  return browser.permissions.request({ origins: [originPattern(origin)] })
}

export function hasOrigin(origin: string) {
  return browser.permissions.contains({ origins: [originPattern(origin)] })
}

export async function releaseSiteAccess(origin: string) {
  const pattern = originPattern(origin)
  const kept = (await local.get("kept")) ?? []
  const sites = [...kept, ...(await deployments()).map(({ drop }) => drop)]
  if (!sites.some((site) => originPattern(site) === pattern)) await browser.permissions.remove({ origins: [pattern] })
}
