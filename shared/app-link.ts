const APP_PROTOCOL = "web+drop:"

const DROP_PATH = /^\/(?:d|drops)\/[\w-]+(?:\/|$)/

export const isDropLink = (path: string) => DROP_PATH.test(path)

export const appLink = (href: string) => APP_PROTOCOL + href

export function appLinkTarget(link: string | null, host: string) {
  const href = link?.startsWith(APP_PROTOCOL) ? link.slice(APP_PROTOCOL.length) : ""
  const url = URL.canParse(href) ? new URL(href) : null
  if (url?.host !== host || !isDropLink(url.pathname)) return null
  return { href, path: url.pathname + url.search + url.hash }
}
