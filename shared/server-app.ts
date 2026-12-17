export const SERVER_APP_BASE = "/__drop/"

export const GATEWAY_BASE = "/_gateway"

export const viewerIsolates = (userAgent: string) => !/\b(?:Chrome|Chromium)\//.test(userAgent)

export const ISOLATED_VIEWER_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
}
