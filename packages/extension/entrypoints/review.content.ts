import { connectRealtimeRoom } from "@vite-hub/realtime/client/browser.js"
import mountReview from "virtual:drop-review"
import { browser } from "wxt/browser"
import {
  REVIEW_HOST_VERSION,
  type ReviewHost,
  type ReviewHostReply,
  type ReviewHostSend,
} from "../../../shared/review-host"
import { OWN_COMMENTS } from "../../../shared/extension"
import { send } from "../lib/messages"

const TAG = "drop-review"
const YIELD = "drop-review:yield"

interface Pill {
  host?: Element
  stop?: AbortController
  mounting: boolean
}

declare global {
  var __dropReviewHost: ReviewHost | undefined
  var __dropExtension: Pill | undefined
}

const ownScript = (drop: string) =>
  Array.from(document.scripts).some((script) => {
    if (!script.src) return false
    const url = new URL(script.src, location.href)
    return url.origin === drop && url.pathname.endsWith("/review.js")
  })

const ownComments = () => document.querySelector(OWN_COMMENTS) !== null

// ViteHub's tools can mount after the pill. They append to <html>, so its children are all there is to watch.
function yieldToOwnComments(pill: Pill, signal: AbortSignal) {
  const watcher = new MutationObserver(() => {
    if (ownComments()) close(pill)
  })
  watcher.observe(document.documentElement, { childList: true })
  signal.addEventListener("abort", () => watcher.disconnect(), { once: true })
}

async function mount(pill: Pill) {
  if (pill.host?.isConnected || pill.mounting || ownComments()) return
  pill.mounting = true
  try {
    const start = await send("notes.targets", {})
    if ("blocked" in start) return
    if (document.querySelector(TAG)) {
      if (!ownScript(start.drop)) return
      window.dispatchEvent(new CustomEvent(YIELD))
    }
    pill.stop = new AbortController()
    let binding = { drop: start.drop, connection: start.connection }
    // SAFETY: the background answers each request with the corresponding ReviewHostReply (lib/host.ts).
    const hostSend = (async (request) => {
      const result = await send("review.host", { request, binding })
      if (request.type === "connect") {
        // SAFETY: the background returns only a session or a destination for a successful connect request.
        const connected = result as ReviewHostReply["connect"]
        if ("destination" in connected) {
          const { drop, connection } = connected.destination
          binding = { drop, connection }
        }
      }
      return result
    }) as ReviewHostSend
    globalThis.__dropReviewHost = {
      version: REVIEW_HOST_VERSION,
      drop: start.drop,
      targets: start.targets,
      ...(start.target ? { target: start.target } : {}),
      ...(start.collapsed ? { collapsed: true } : {}),
      ...(start.commentError ? { commentError: start.commentError } : {}),
      send: hostSend,
      signal: pill.stop.signal,
      realtime: { connectRealtimeRoom },
    }
    const before = new Set(document.querySelectorAll(TAG))
    mountReview()
    pill.host = Array.from(document.querySelectorAll(TAG)).find((element) => !before.has(element))
    if (pill.host) yieldToOwnComments(pill, pill.stop.signal)
  } finally {
    pill.mounting = false
  }
}

function close(pill: Pill) {
  if (!pill.host?.isConnected) return
  pill.stop?.abort()
  pill.host = undefined
  pill.stop = undefined
  void send("pill.closed", {}).catch(() => undefined)
}

export default defineContentScript({
  registration: "runtime",
  matches: [],
  main() {
    if (window.top !== window) return
    if (globalThis.__dropExtension) {
      if (globalThis.__dropExtension.host?.isConnected) globalThis.__dropReviewHost?.unfold?.()
      else void mount(globalThis.__dropExtension)
      return
    }
    const pill: Pill = { mounting: false }
    globalThis.__dropExtension = pill
    browser.runtime.onMessage.addListener((message: unknown, _sender, reply: (shown: boolean) => void) => {
      if (typeof message !== "object" || message === null || !("type" in message) || message.type !== "pill.toggle")
        return undefined
      if (pill.host?.isConnected) {
        if (globalThis.__dropReviewHost?.unfold?.()) {
          reply(true)
          return undefined
        }
        close(pill)
        reply(false)
        return undefined
      }
      void mount(pill).then(() => reply(Boolean(pill.host?.isConnected)))
      return true
    })
    void mount(pill)
  },
})
