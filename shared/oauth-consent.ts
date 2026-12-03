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

export function grantsOnlyNotes(resource: unknown) {
  const resources = [resource].flat()
  return (
    resources.length > 0 &&
    resources.every(
      (value) => typeof value === "string" && URL.canParse(value) && new URL(value).pathname === NOTES_PATH,
    )
  )
}
