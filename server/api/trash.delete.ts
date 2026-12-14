import { defineHandler, HTTPError } from "vite-hub/server"
import { emptyTrash } from "../utils/drops"
import { requireIdentity } from "../utils/identity"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people can empty the Trash." })
  const cursor = event.url.searchParams.get("before")
  const before = cursor === null ? undefined : Number(cursor)
  if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0 || before > Date.now()))
    throw new HTTPError({ status: 400, statusText: "Invalid Trash continuation." })
  return emptyTrash(who, event, before)
})
