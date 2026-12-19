import { signInPath } from "./sign-in"

export type ErrorReason = "signed-out" | "not-found" | "too-large" | "offline" | "unavailable" | "broken"
export type ErrorPage = {
  reason: ErrorReason
  title: string
  description: string
  status: number | null
  action: { label: string; kind: "retry" | "link"; to: string }
  secondary: { label: string; to: string } | null
}

const NETWORK = /failed to fetch|network ?error|load failed|networkerror|err_internet|err_network|fetch failed/i

export function errorPage(
  failure: { status?: number | null; message?: string | null },
  path: string,
  {
    online = true,
    signedIn = false,
    authProxy = false,
  }: { online?: boolean; signedIn?: boolean; authProxy?: boolean } = {},
): ErrorPage {
  const status = failure.status && failure.status >= 400 ? failure.status : null
  const thing = path.startsWith("/f/") ? "file" : path.startsWith("/d/") ? "drop" : "page"
  const retry = { label: "Try again", kind: "retry", to: path } as const
  const home = { label: signedIn ? "My drops" : "Home", to: signedIn ? "/drops" : "/" }
  if (status === 401 || status === 403)
    return {
      reason: "signed-out",
      title: signedIn ? `You can't open this ${thing}` : `Sign in to open this ${thing}`,
      description: signedIn
        ? "This account doesn't have access. Ask whoever sent the link to share it with you."
        : "Private content opens right after you sign in with an account that has access.",
      status,
      action: signedIn
        ? { label: "Use another account", kind: "link", to: `/signin?redirect=${encodeURIComponent(path)}` }
        : {
            label: "Sign in with GitHub",
            kind: "link",
            to: signInPath(path, { proxy: authProxy, choose: true, via: "card" }),
          },
      secondary: home,
    }
  if (status === 404 || status === 410)
    return {
      reason: "not-found",
      title: status === 410 ? `This ${thing} expired` : `This ${thing} isn't here`,
      description:
        status === 410
          ? "Nobody opened it for a while, so it stopped being served. Its owner can renew it."
          : "The link may be mistyped, or the owner deleted it. Check the address, or ask for a new link.",
      status,
      action: { label: home.label, kind: "link", to: home.to },
      secondary: null,
    }
  if (status === 413 || status === 507)
    return {
      reason: "too-large",
      title: `This ${thing} is too big to open here`,
      description: "It's larger than this page can load. Try again, or ask its owner for a smaller version.",
      status,
      action: retry,
      secondary: home,
    }
  if (!online || (!status && NETWORK.test(failure.message ?? "")))
    return {
      reason: "offline",
      title: online ? "Can't reach Drop" : "You're offline",
      description: online
        ? "The request didn't get through. Check your connection and try again."
        : "Reconnect to the internet, then try again. Nothing was lost.",
      status,
      action: retry,
      secondary: home,
    }
  if (status === 429 || (status && status >= 500))
    return {
      reason: "unavailable",
      title: status === 429 ? "Too many requests" : "Drop had a problem opening this",
      description: status === 429 ? "Wait a moment, then try again." : "This is on our side. Try again in a moment.",
      status,
      action: retry,
      secondary: home,
    }
  return {
    reason: "broken",
    title: `This ${thing} failed to load`,
    description: "Something went wrong while showing it. Try again. If it keeps happening, report it.",
    status,
    action: retry,
    secondary: home,
  }
}

// Reports the same context the error page shows, so the operator needn't ask for it.
export function errorReportDetails(
  page: Pick<ErrorPage, "reason" | "status">,
  { id, message, code, at }: { id?: string | null; message?: string | null; code?: string | null; at: string },
) {
  return [
    "I could not open this link.",
    `Error: ${page.reason}${page.status ? ` (HTTP ${page.status})` : ""}`,
    code && `Code: ${code}`,
    id && `Drop: ${id}`,
    message && `Message: ${message.slice(0, 200)}`,
    `Time: ${at}`,
  ]
    .filter(Boolean)
    .join("\n")
}

// Pasted into an agent: the error as the person saw it, and what to check first.
export function errorAgentPrompt(
  page: Pick<ErrorPage, "reason" | "status">,
  { url, message, code, at }: { url: string; message?: string | null; code?: string | null; at: string },
) {
  return [
    "Drop could not open a page for me. Find out why and fix it, or tell me what I should do.",
    "",
    `URL: ${url}`,
    `Error: ${page.reason}${page.status ? ` (HTTP ${page.status})` : ""}`,
    ...(code ? [`Code: ${code}`] : []),
    ...(message ? [`Message: ${message.slice(0, 300)}`] : []),
    `Time: ${at}`,
    "",
    "Start with the Drop's activity and errors (read_drop), then the server logs for that time.",
  ].join("\n")
}
