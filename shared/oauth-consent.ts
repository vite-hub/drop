export const EXTENSION_REDIRECT = /^https:\/\/[a-z0-9-]+\.(?:chromiumapp\.org|extensions\.allizom\.org)\/$/

export const NOTES_PATH = "/api/review/notes"

export const FEED_PATH = "/api/agent/feed"

export function consentDestination(redirectUri: string) {
  if (!URL.canParse(redirectUri)) return null
  const url = new URL(redirectUri)
  if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    return { local: true, label: "an app on this computer" }
  if (EXTENSION_REDIRECT.test(redirectUri)) return { local: true, label: "an extension in this browser" }
  if (!["http:", "https:"].includes(url.protocol))
    return { local: true, label: `the app that opens ${url.protocol} links` }
  return { local: false, label: url.host }
}

const GRANTS = new Map<string, "notes" | "feed">([
  [NOTES_PATH, "notes"],
  [FEED_PATH, "feed"],
])

export function grantKind(resource: unknown): "notes" | "feed" | "full" {
  const kinds = new Set(
    [resource].flat().map((value) => {
      const path = typeof value === "string" && URL.canParse(value) ? new URL(value).pathname : ""
      return GRANTS.get(path) ?? "full"
    }),
  )
  return kinds.size === 1 ? [...kinds][0]! : "full"
}
