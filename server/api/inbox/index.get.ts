import { INBOX_COPY } from "#shared/inbox"
import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { callInbox, listInboxOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  event.res.headers.set("X-Drop-Offline", `${INBOX_COPY}/${who.userId}`)
  const query = event.url.searchParams
  const { output } = await callInbox(event, who, "http", listInboxOperation, {
    cursor: query.get("cursor") ?? undefined,
    includeSent: query.get("includeSent") === "1" || undefined,
    view: query.get("view") ?? undefined,
    folder: query.get("folder") || undefined,
  })
  return output
})
