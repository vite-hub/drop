import { isSitePattern, siteAddress, siteAddressesFor } from "../../../shared/review"
import { currentDrop, parseAddress } from "./deployment"
import { local } from "./storage"

type Rules = Record<string, string>

export function ruleAddress(input: string) {
  const address = input.trim().split(/[?#]/, 1)[0]!
  const url = parseAddress(address)
  if (!url) return
  const site = siteAddress(url.origin)
  if (!site) return
  if (url.pathname === "/" && !address.endsWith("/")) return site
  if (!isSitePattern(site)) return site + url.pathname
}

export function destination(url: URL, rules: Rules, fallback: string) {
  const match = siteAddressesFor(url.origin).find((key) => rules[key])
  const site = match ? rules[match]! : fallback
  return { site, drop: rules[url.origin + url.pathname] ?? site, match }
}

export async function dropFor(url: URL) {
  return destination(url, (await local.get("rules")) ?? {}, await currentDrop()).drop
}

export async function toolbarDestination(url: URL) {
  const rules = (await local.get("rules")) ?? {}
  const { drop, site } = destination(url, rules, await currentDrop())
  const only = drop !== site
  const paths = Object.keys(rules)
    .filter((key) => key.startsWith(url.origin + "/") && (rules[key] === drop) === only)
    .map((key) => key.slice(url.origin.length))
  return paths.length ? { drop, pages: { only, paths } } : { drop }
}
