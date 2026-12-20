import { defineCachedFunction } from "nitro/cache"
import { FAVICON_PATH } from "#shared/resources"
import { siteTile } from "#shared/site-tile"

export const FAVICON_HOST = /^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)*$/

type Favicon = { type: string; body: string; missing?: true }
const MAX_BYTES = 64 * 1024
const RASTER = new Set([
  "image/png",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/jpeg",
  "image/gif",
  "image/webp",
])
const DAY = 60 * 60 * 24

function base64(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

async function ownIcon(host: string): Promise<Favicon | null> {
  const encoded = encodeURIComponent(host)
  const timeout = AbortSignal.timeout(4000)
  const fallback = new AbortController()
  const google = providerIcon(`https://www.google.com/s2/favicons?domain=${encoded}&sz=64`, timeout)
  const duckduckgo = providerIcon(
    `https://icons.duckduckgo.com/ip3/${encoded}.ico`,
    AbortSignal.any([timeout, fallback.signal]),
  )
  const icon = await google
  if (!icon) return duckduckgo
  fallback.abort()
  return icon
}

async function providerIcon(url: string, signal: AbortSignal): Promise<Favicon | null> {
  try {
    const response = await fetch(url, { signal })
    const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? ""
    if (!response.ok || !RASTER.has(type)) {
      void response.body?.cancel().catch(() => {})
      return null
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    return bytes.length && bytes.length <= MAX_BYTES ? { type, body: base64(bytes) } : null
  } catch {
    return null
  }
}

const PUBLIC_SUFFIXES = { allowPrivateDomains: true, detectSpecialUse: true }
const loadTldts = () => import("tldts")

async function publicSite(host: string) {
  const { parse } = await loadTldts()
  const site = parse(host, PUBLIC_SUFFIXES)
  return !site.isSpecialUse && (site.isIcann || site.isPrivate) ? site : null
}
const tileName = (host: string, site: Awaited<ReturnType<typeof publicSite>>) => site?.domainWithoutSuffix || host

function hostsOf(host: string, site: string | null | undefined) {
  if (!site) return []
  const labels = host.split(".")
  const depth = labels.length - site.split(".").length
  return labels.slice(0, depth + 1).map((_, start) => labels.slice(start).join("."))
}

export const siteIcon = defineCachedFunction(
  async (host: string): Promise<Favicon> => {
    const site = await publicSite(host)
    for (const candidate of hostsOf(host, site?.domain)) {
      const icon = await ownIcon(candidate)
      if (icon) return icon
    }
    return { type: "image/svg+xml", body: btoa(siteTile(tileName(host, site))), missing: true }
  },
  {
    name: "favicons",
    maxAge: 30 * DAY,
    swr: true,
    getKey: (host: string) => host,
    validate: (entry) =>
      entry.value !== undefined && (!entry.value.missing || Date.now() - (entry.mtime ?? 0) < DAY * 1000),
  },
)

const FAVICON_SRC = new RegExp(`(\\s)src="(${FAVICON_PATH}([^"]*))"`, "g")

export async function absoluteFavicons(html: string, origin: string) {
  if (!html.includes(FAVICON_PATH)) return html
  const { parse } = await loadTldts()
  return html.replace(FAVICON_SRC, (_attribute, space: string, src: string, requested: string) => {
    const host = requested.toLowerCase().replace(/:\d{1,5}$/, "")
    const parsed = FAVICON_HOST.test(host) ? parse(host, PUBLIC_SUFFIXES) : null
    const site = parsed && !parsed.isSpecialUse && (parsed.isIcann || parsed.isPrivate) ? parsed : null
    const name = FAVICON_HOST.test(host) ? tileName(host, site) : null
    return `${space}src="${origin}${src}"${name ? ` data-drop-site="${name}"` : ""}`
  })
}
