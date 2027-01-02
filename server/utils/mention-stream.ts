import { checkCaller } from "vite-hub/auth/server"
import { H3Event } from "vite-hub/server"
import { eventId, mentionPage, wakingEvents } from "./agent-deliveries"
import { identify, type Identity } from "./identity"
import { startListening, stopListening } from "./agent-states"
import { afterResponse, logError } from "./logs"

export const MENTIONED = "agent.mentioned"
export const MAX_EVENTS = 100

const CHECK_MS = 2000
const VERIFY_MS = 30_000
const MAX_FAILURES = 3
const LIFE_MS = 5 * 60_000
const MAX_PAGES = 40

type Page = Awaited<ReturnType<typeof mentionPage>>
type Waking = Awaited<ReturnType<typeof wakingEvents>>

export const occurrence = ({ seq, delivery, at }: Waking["events"][number]) => ({
  eventId: eventId(delivery, seq),
  name: MENTIONED,
  timestamp: new Date(at).toISOString(),
  data: { delivery },
})

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener("abort", done)
    if (signal.aborted) done()
  })

async function verifyAgain({ req }: H3Event) {
  const request = new Request(req.url, { method: req.method, headers: req.headers })
  const event = new H3Event(Object.assign(request, { runtime: req.runtime }))
  const [refused] = await checkCaller(event)
  if (refused?.code === "AUTH_MCP_TOKEN_INVALID" && refused.data.reason === "expired") return "expired"
  const who = refused ? null : await identify(event)
  return who?.actorKind === "agent" ? { event, who } : "revoked"
}

function batchOf(page: Page, { events, truncated }: Waking) {
  const end = page.hasMore ? page.cursor : Math.max(page.cursor, page.head)
  const gap = page.lost || truncated
  return { events, gap, start: (events[0]?.seq ?? end + 1) - 1, end, hasMore: page.hasMore }
}

export async function openMentionStream(
  event: H3Event,
  who: Identity,
  keyHash: string,
  { cursor, since, heartbeatMs }: { cursor?: number; since: number; heartbeatMs: number },
) {
  const read = (from?: number) => mentionPage(who.userId, keyHash, { cursor: from, limit: MAX_EVENTS })
  const page = await read(cursor)
  const first = batchOf(page, await wakingEvents(event, who, keyHash, page.rows, since))
  let until = await startListening(event, who.userId, keyHash)
  const stop = () => afterResponse(event, stopListening(who.userId, keyHash, until), "mention-stream")

  return async function* (signal: AbortSignal) {
    const ends = Date.now() + LIFE_MS
    signal.addEventListener("abort", () => Date.now() < ends && stop())
    let position = cursor ?? first.end
    let floor = since
    let verified = Date.now()
    let sent = 0
    let pages = 0
    let failures = 0
    let batch = first
    while (!signal.aborted) {
      if (!sent || batch.gap) {
        yield {
          method: "active",
          params: { cursor: String(batch.gap ? batch.start : position), truncated: batch.gap, heartbeatMs },
        }
        sent = Date.now()
      }
      for (const item of batch.events) {
        if (signal.aborted) return
        yield { method: "event", params: { ...occurrence(item), cursor: String(item.seq) } }
        sent = Date.now()
      }
      position = batch.end
      if (Date.now() - sent >= heartbeatMs) {
        yield { method: "heartbeat", params: { cursor: String(position) } }
        sent = Date.now()
      }
      if (signal.aborted || Date.now() >= ends || pages >= MAX_PAGES) return
      if (!batch.hasMore) {
        if (!failures) floor = 0
        await pause(Math.min(CHECK_MS, sent + heartbeatMs - Date.now()), signal)
        if (signal.aborted) return
      }

      try {
        const next = await read(position)
        if (signal.aborted) return
        let waking: Waking = { events: [], truncated: false }
        if (next.rows.length || Date.now() - verified >= VERIFY_MS) {
          const access = await verifyAgain(event)
          if (signal.aborted || access === "expired") return
          if (access === "revoked") {
            await stop()
            yield {
              method: "terminated",
              params: { error: { code: -32024, message: "Forbidden", data: { reason: "Access revoked" } } },
            }
            return
          }
          verified = Date.now()
          until = await startListening(event, who.userId, keyHash)
          waking = await wakingEvents(access.event, access.who, keyHash, next.rows, floor)
          if (next.rows.length) pages++
        }
        batch = batchOf(next, waking)
        failures = 0
      } catch (error) {
        logError(undefined, error instanceof Error && error.cause ? error.cause : error, { action: "mention-stream" })
        yield { method: "error", params: { error: { code: -32603, message: "Could not check for mentions" } } }
        sent = Date.now()
        if (++failures >= MAX_FAILURES) return
        batch = { events: [], gap: false, start: position, end: position, hasMore: false }
      }
    }
  }
}
