import { INBOX_COPY } from "#shared/inbox"
import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { inboxConversation } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  event.res.headers.set("X-Drop-Offline", `${INBOX_COPY}/${who.userId}`)
  return inboxConversation(event, who, event.url.searchParams.get("id") ?? "")
})
