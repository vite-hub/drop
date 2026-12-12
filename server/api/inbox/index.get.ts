import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { listInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  return listInbox(event, who, event.url.searchParams.get("cursor") ?? undefined)
})
