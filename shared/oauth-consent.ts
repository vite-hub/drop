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

const SIGN_IN = "Sign in to choose whether it can drop docs and apps for you and read their comments."
export const consentGrants = {
  notes: {
    title: (name: string) => `Allow ${name} to save your comments?`,
    signIn: SIGN_IN,
    items: ["Save your comments and their screenshots", "Read comments on the sites you open"],
  },
  feed: {
    title: (name: string) => `Connect ${name} to your agents' messages?`,
    signIn: "Sign in to choose whether it can tell which session your messages and answers are for.",
    items: ["See which session your messages and answers are for", "Confirm when they arrive"],
    note: "It can't read your drops or publish.",
  },
  full: {
    title: (name: string) => `Allow ${name} to use Drop?`,
    signIn: SIGN_IN,
    items: [
      "Publish docs and apps and choose who can open them",
      "Read your drops and their comments",
      "Publish new versions",
      "Read and answer Inbox messages",
    ],
  },
}
