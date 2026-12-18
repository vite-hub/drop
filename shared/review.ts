import type { ReviewBuild } from "./schemas"
import type { GitHubPull, PreviewPulls } from "./types"

export const REVIEW_TOKEN_HOURS = 12

export const MAX_REVIEW_PAGE = 1000
export const REVIEW_PR = /^[1-9]\d{0,14}$/
export const REVIEW_COMMIT = /^[\da-f]{7,64}$/i

export const isLocal = (hostname: string) =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".localhost")

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

function exactOrigin(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return null
  }
  if (parsed.username || parsed.password) return null
  if (parsed.protocol === "https:") return parsed.origin
  return parsed.protocol === "http:" && isLocal(parsed.hostname) ? parsed.origin : null
}

export function siteAddress(url: string): string | null {
  const text = url.trim()
  const wild = text.match(/^(https?:\/\/)(\*\*?)\.([^/?#*]+)(?:[/?#][^*]*)?$/i)
  if (!wild) return text.includes("*") ? null : exactOrigin(text)
  const sample = exactOrigin(`${wild[1]}x.${wild[3]}`)
  if (!sample) return null
  const host = new URL(sample).hostname
  const rest = host.slice(2).split(".")
  if (!host.startsWith("x.") || /^\d+$/.test(rest.at(-1)!) || (rest.length < 2 && host !== "x.localhost")) return null
  if (wild[2] === "**" && rest.at(-1) === "") return null
  return sample.replace("://x.", `://${wild[2]}.`)
}

export const SITE_ADDRESS_RULE =
  "Use https, or http on localhost. A pattern starts with *. for one label, like https://*.preview.example.com, or with **. for any depth."

export function previewLabel(siteUrl: string, origin: string): string | null {
  const wild = siteUrl.match(/^(https?:\/\/)(\*\*?)\.(.+)$/)
  if (!wild || exactOrigin(origin) !== origin) return null
  const prefix = wild[1]!
  const suffix = `.${wild[3]}`
  if (!origin.startsWith(prefix) || !origin.endsWith(suffix)) return null
  const label = origin.slice(prefix.length, origin.length - suffix.length)
  return (wild[2] === "**" ? label.split(".") : [label]).every((part) => LABEL.test(part)) ? label : null
}

export const siteMatches = (address: string, origin: string): boolean =>
  isSitePattern(address) ? previewLabel(address, origin) !== null : exactOrigin(origin) === origin && address === origin

export function siteCovers(siteUrl: string | null | undefined, address: string): boolean {
  const origin = exactOrigin(address)
  return !!siteUrl && !!origin && siteMatches(siteUrl, origin)
}

export function previewOrigin(siteUrl: string, label: string) {
  const origin = siteUrl.replace(/\*+/, () => label)
  return siteMatches(siteUrl, origin) ? origin : null
}

export function sitePageUrl(siteUrl: string | null | undefined, page: string | null) {
  if (!siteUrl || !page) return
  const address = page.startsWith("/") && !isSitePattern(siteUrl) ? siteUrl + page : page
  if (siteCovers(siteUrl, address)) return new URL(address)
}

export function reviewQuery(siteUrl: string, address: URL, build?: ReviewBuild) {
  const query = new URLSearchParams()
  if (isSitePattern(siteUrl)) query.set("preview", previewLabel(siteUrl, address.origin) ?? address.hostname)
  const path = address.pathname + address.search + address.hash
  if (path !== "/") query.set("path", path)
  if (build?.pr) query.set("pr", build.pr)
  if (build?.commit) query.set("commit", build.commit)
  return query
}

const MAX_PATTERN_LABELS = 10

export function siteAddressesFor(origin: string): string[] {
  if (exactOrigin(origin) !== origin) return []
  const { protocol, hostname, port } = new URL(origin)
  if (hostname.startsWith("[")) return [origin]
  const labels = hostname.split(".")
  const deep = labels.length <= MAX_PATTERN_LABELS
  const patterns = labels.slice(1).flatMap((_, at) => {
    const parent = `${labels.slice(at + 1).join(".")}${port ? `:${port}` : ""}`
    return [at ? null : siteAddress(`${protocol}//*.${parent}`), deep ? siteAddress(`${protocol}//**.${parent}`) : null]
  })
  return [origin, ...patterns.filter((pattern) => pattern !== null)]
}

export const isSitePattern = (address: string) => address.includes("*")

const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/

export function previewPullsProblem(siteUrl: string, { repo, label }: PreviewPulls): string | null {
  if (!isSitePattern(siteUrl))
    return "Only a site with a pattern address, like https://*.preview.example.com, has previews."
  if (!GITHUB_REPO.test(repo)) return `${repo} isn't a GitHub repository: write it as owner/name.`
  const [before, after, extra] = label.split("{number}")
  if (after === undefined || extra !== undefined) return "Put {number} in the label exactly once, like pr{number}-demo."
  if (![1, 15].every((digits) => previewOrigin(siteUrl, before + "9".repeat(digits) + after)))
    return `${label} doesn't make a host label: use lowercase letters, digits and inner dashes around {number}.`
  return null
}

export function previewPull(
  siteUrl: string,
  { repo, label: template }: PreviewPulls,
  origin: string,
): GitHubPull | null {
  const label = previewLabel(siteUrl, origin)
  if (label === null) return null
  const [before = "", after = ""] = template.split("{number}")
  if (label.length < before.length + after.length || !label.startsWith(before) || !label.endsWith(after)) return null
  const number = label.slice(before.length, label.length - after.length)
  return REVIEW_PR.test(number)
    ? { repo, number: Number(number), url: `https://github.com/${repo}/pull/${number}` }
    : null
}

export const siteHost = (address: string) => address.replace(/^https?:\/\//, "")

export const reviewSnippet = (dropOrigin: string) => `<script src="${dropOrigin}/review.js" defer></script>`

export const reviewBookmarklet = (dropOrigin: string) =>
  `javascript:(function(){var s=document.createElement("script");s.src=${JSON.stringify(`${dropOrigin}/review.js`)};document.documentElement.appendChild(s)})()`
