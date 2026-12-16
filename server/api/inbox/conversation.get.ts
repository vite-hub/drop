import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { callInbox, conversationOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  const { output } = await callInbox(event, who, "http", conversationOperation, {
    id: event.url.searchParams.get("id") ?? "",
  })
  return output
})
