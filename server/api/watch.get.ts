import { defineHandler, type H3Event } from "vite-hub/server"
import { describeActs, nextWatch, ownerActs, watchedDrops, watchKey } from "../utils/watch"

const answer = (status: number, text: string | null) =>
  new Response(text, {
    status,
    headers: { "Cache-Control": "no-store", ...(text ? { "Content-Type": "text/plain; charset=utf-8" } : {}) },
  })

const MAX_WAIT_S = 50
const CHECK_MS = 5_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// With ?wait=N the request holds up to N seconds (50 at most) until something is new, so a listener makes one request per
// wait, not one every few seconds. Without it the answer is immediate.
export default defineHandler(async (event) => {
  const wait = Math.min(Math.max(Number(event.url.searchParams.get("wait")) || 0, 0), MAX_WAIT_S) * 1000
  const until = Date.now() + wait
  for (;;) {
    const response = await check(event)
    if (response.status !== 204 || Date.now() + CHECK_MS > until) return response
    await sleep(CHECK_MS)
  }
})

async function check(event: H3Event) {
  const key = await watchKey(event, event.url.searchParams.get("key") ?? "")
  if (!key) return answer(410, "No watch with that key. Stop watching.")
  if (key.exp <= Date.now()) return answer(410, "This watch is over. Stop watching.")
  const found = await watchedDrops(event, key)
    .then(async (drops) => drops && { drops, acts: await ownerActs(drops, key) })
    .catch(() => undefined)
  if (found === undefined) return answer(503, null)
  if (found === null) return answer(410, "Nothing left to watch. Stop watching.")
  if (!found.acts.fresh.length) return answer(204, null)
  const next = await nextWatch(event, key, found.acts.all)
  return answer(200, [...describeActs(found.drops, found.acts.fresh), `Next: ${next}`].join("\n"))
}
