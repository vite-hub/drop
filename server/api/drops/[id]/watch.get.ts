import { defineHandler } from "h3"
import { findDrop } from "../../../utils/drops"
import { routeId } from "../../../utils/params"
import { ownerActsSince, watchKey } from "../../../utils/watch"

const answer = (status: number, text: string | null) =>
  new Response(text, {
    status,
    headers: { "Cache-Control": "no-store", ...(text ? { "Content-Type": "text/plain; charset=utf-8" } : {}) },
  })

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const key = await watchKey(event, event.url.searchParams.get("key") ?? "")
  if (!key || key.d !== id) return answer(404, "No watch with that key.")
  const drop = key.exp > Date.now() ? await findDrop(id, event) : undefined
  if (!drop || drop.trashedAt || drop.expired) return answer(410, "Review window over. Stop watching.")
  const line = await ownerActsSince(drop, key.since).catch(() => undefined)
  if (line === undefined) return answer(503, null)
  return line ? answer(200, line) : answer(204, null)
})
