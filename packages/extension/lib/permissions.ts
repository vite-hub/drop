import { browser } from "wxt/browser"
import { originPattern } from "./deployment"

export const isFirefox = browser.runtime.getURL("/").startsWith("moz-extension:")

export function allowOrigin(origin: string) {
  return browser.permissions.request({ origins: [originPattern(origin)] })
}

export function hasOrigin(origin: string) {
  return browser.permissions.contains({ origins: [originPattern(origin)] })
}
