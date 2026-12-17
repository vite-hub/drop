/** Where a server app's origin keeps Drop's files: the runner, Vivari's files, the archive and its start command. */
export const SERVER_APP_BASE = "/__drop/"

/**
 * Whether the browser needs the viewer itself cross-origin isolated to run a server app in a frame. Chromium (not iOS, where every browser is WebKit) isolates
 * the frame alone with `Document-Isolation-Policy`; Firefox and Safari need COOP and COEP on the viewer.
 */
export const viewerIsolates = (userAgent: string) => !/\b(?:Chrome|Chromium)\//.test(userAgent)

/** The viewer's headers for a server app in a browser of {@link viewerIsolates}. */
export const ISOLATED_VIEWER_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
}
