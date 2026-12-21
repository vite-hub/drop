import { fetchFavicon } from "unlogo/server"
import { base64 } from "#shared/utils/bytes"
import { defineCachedFunction } from "nitro/cache"
import { FAVICON_PATH } from "#shared/resources"
import { siteTile } from "#shared/site-tile"

export const FAVICON_HOST = /^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)*$/

type Favicon = { type: string; body: string; missing?: true }
const DAY = 60 * 60 * 24

const PUBLIC_SUFFIXES = { allowPrivateDomains: true, detectSpecialUse: true }
const loadTldts = () => import("tldts")

async function publicSite(host: string) {
  const { parse } = await loadTldts()
  const site = parse(host, PUBLIC_SUFFIXES)
  return !site.isSpecialUse && (site.isIcann || site.isPrivate) ? site : null
}
const tileName = (host: string, site: Awaited<ReturnType<typeof publicSite>>) => site?.domainWithoutSuffix || host

export const siteIcon = defineCachedFunction(
  async (host: string): Promise<Favicon> => {
    const site = await publicSite(host)
    const icon = site && (await fetchFavicon(host, { parentDomain: true, parallel: true }))
    if (icon) return { type: icon.type, body: base64(icon.bytes) }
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
