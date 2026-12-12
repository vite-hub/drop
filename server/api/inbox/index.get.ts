import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { listInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  const query = event.url.searchParams
  return listInbox(event, who, query.get("cursor") ?? undefined, query.get("includeSent") === "1")
})
