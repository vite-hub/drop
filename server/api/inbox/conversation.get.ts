import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { inboxConversation } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  return inboxConversation(event, who, event.url.searchParams.get("id") ?? "")
})
