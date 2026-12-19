export function pageAt(pages: string[], path: string): string | null {
  const clean = path.replace(/^\/+/, "")
  const candidates = [clean, `${clean.replace(/\/$/, "")}/index.html`.replace(/^\//, ""), `${clean}.html`]
  return candidates.find((candidate) => candidate && pages.includes(candidate)) ?? null
}

export const pageUrl = (page: string): string =>
  encodeURI(`/${page.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`)

export function appStaticPageFor(pages: string[], location: string): string | null {
  let path = location.replace(/[?#].*$/s, "")
  try {
    path = decodeURIComponent(path)
  } catch {}
  return pageAt(pages, path)
}

export function appPageFor(pages: string[], location: string): string {
  return (
    appStaticPageFor(pages, location) ?? ["404.html", "200.html"].find((page) => pages.includes(page)) ?? "index.html"
  )
}

export function appLocation(path: string | null | undefined, hash = ""): string | null {
  if (!path) return null
  const base = "https://app.invalid"
  let url: URL
  try {
    url = new URL(path.startsWith("/") ? path : `/${path}`, base)
  } catch {
    return null
  }
  if (url.origin !== base) return null
  return `${url.pathname}${url.search}${url.hash || (hash.length > 1 ? hash : "")}`
}
