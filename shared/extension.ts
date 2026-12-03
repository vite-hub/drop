export type ExtensionBrowser = "chrome" | "firefox"

const EXTENSION_STORES: Record<ExtensionBrowser, string | null> = {
  chrome: null,
  firefox: null,
}

const EXTENSION_DOCS = "/docs/extension"

export const EXTENSION_MARKER = "data-drop-extension"

// Every Drop deployment's own pages carry this meta, so the extension leaves their comments to Drop.
export const DROP_PAGE_META = "drop-app"

// Pages that bring their own comments keep them, and the extension's pill stays off: a Drop's own pages, and pages
// that run ViteHub's page tools (its pill, or the mark left while someone has them turned off).
export const OWN_COMMENTS = `meta[name="${DROP_PAGE_META}"], vitehub-pill, vitehub-tools-off`

export function extensionBrowser(userAgent: string): ExtensionBrowser | null {
  if (/Firefox\//.test(userAgent)) return "firefox"
  if (/Chrome\/|Chromium\//.test(userAgent)) return "chrome"
  return null
}

export function extensionLink(kind: ExtensionBrowser | null) {
  return (kind && EXTENSION_STORES[kind]) ?? EXTENSION_DOCS
}
