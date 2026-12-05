import { defineHandler } from "vite-hub/server"
import { describeActs, nextWatch, ownerActs, watchedDrops, watchKey } from "../utils/watch"

const answer = (status: number, text: string | null) =>
  new Response(text, {
    status,
    headers: { "Cache-Control": "no-store", ...(text ? { "Content-Type": "text/plain; charset=utf-8" } : {}) },
  })

export default defineHandler(async (event) => {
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
})
