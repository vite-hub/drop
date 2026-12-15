import { INBOX_COPY } from "#shared/inbox"
import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { listInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  event.res.headers.set("X-Drop-Offline", `${INBOX_COPY}/${who.userId}`)
  const query = event.url.searchParams
  const view = query.get("view")
  return listInbox(
    event,
    who,
    query.get("cursor") ?? undefined,
    query.get("includeSent") === "1",
    view === "pending" || view === "done" || view === "queue" || view === "snoozed" ? view : undefined,
    query.get("folder") || undefined,
  )
})
