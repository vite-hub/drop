import { defineHandler, type H3Event } from "vite-hub/server"
import { noticeWatch } from "../utils/presence"
import { describeActs, nextWatch, watchActs, watchedDrops, watchKey, type WatchKey } from "../utils/watch"

const answer = (status: number, text: string | null) =>
  new Response(text, {
    status,
    headers: { "Cache-Control": "no-store", ...(text ? { "Content-Type": "text/plain; charset=utf-8" } : {}) },
  })

const MAX_WAIT_S = 50
const RECHECK_MS = 25_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default defineHandler(async (event) => {
  const wait = Math.min(Math.max(Number(event.url.searchParams.get("wait")) || 0, 0), MAX_WAIT_S) * 1000
  const started = Date.now()
  const until = started + wait
  const key = await watchKey(event, event.url.searchParams.get("key") ?? "")
  if (!key) return answer(410, "No watch with that key. Stop watching.")
  for (let checkAt = started; ; checkAt = Math.min(checkAt + RECHECK_MS, until)) {
    const now = Date.now()
    const delay = Math.min(checkAt, key.exp) - now
    if (delay > 0) await sleep(delay)
    if (key.exp <= Date.now()) return answer(410, "This watch is over. Stop watching.")
    const response = await check(event, key)
    if (response.status !== 204 || checkAt === until || Date.now() >= until) return response
  }
})

async function check(event: H3Event, key: WatchKey) {
  const found = await watchedDrops(event, key)
    .then(async (drops) => drops && { drops, acts: await watchActs(event, drops, key) })
    .catch(() => undefined)
  if (found === undefined) return answer(503, null)
  if (found === null) return answer(410, "Nothing left to watch. Stop watching.")
  const agent = key.agent
  if (agent) {
    const rooms = new Set([...key.d, key.f, ...found.acts.fresh.map((act) => act.drop)])
    await Promise.all(
      found.drops.filter((drop) => rooms.has(drop.id)).map((drop) => noticeWatch(event, drop.id, agent)),
    )
  }
  if (!found.acts.fresh.length) return answer(204, null)
  const next = await nextWatch(event, key, found.acts.all)
  return answer(200, [...describeActs(found.drops, found.acts.fresh), `Next: ${next}`].join("\n"))
}
