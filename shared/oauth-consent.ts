export const EXTENSION_REDIRECT = /^https:\/\/[a-z0-9-]+\.(?:chromiumapp\.org|extensions\.allizom\.org)\/$/

export const NOTES_PATH = "/api/review/notes"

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

const GRANTS = new Map<string, "notes">([[NOTES_PATH, "notes"]])

export function grantKind(resource: unknown): "notes" | "full" {
  const kinds = new Set(
    [resource].flat().map((value) => {
      const path = typeof value === "string" && URL.canParse(value) ? new URL(value).pathname : ""
      return GRANTS.get(path) ?? "full"
    }),
  )
  return kinds.size === 1 ? [...kinds][0]! : "full"
}

const SIGN_IN = "Sign in to review access."
export const consentGrants = {
  notes: {
    title: (name: string) => `Allow ${name} to save comments?`,
    signIn: SIGN_IN,
    items: ["Save comments and screenshots", "Read comments on sites you open"],
  },
  feed: {
    title: (name: string) => `Connect ${name} to agent messages?`,
    signIn: SIGN_IN,
    items: ["Match messages and answers to sessions", "Confirm delivery"],
    note: "Can't read or publish drops.",
  },
  full: {
    title: (name: string) => `Allow ${name} to use Drop?`,
    signIn: SIGN_IN,
    items: [
      "Publish drops and new versions",
      "Change who can open your drops",
      "Read your drops and comments",
      "Read and answer Inbox messages",
    ],
  },
}
