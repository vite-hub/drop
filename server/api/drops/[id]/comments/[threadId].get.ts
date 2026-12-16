import { defineHandler, HTTPError } from "vite-hub/server"
import { listComments, readerOf, withAuthorEmails } from "../../../../utils/comments"
import { findDropAt, permissions } from "../../../../utils/drops"
import { requireIdentity } from "../../../../utils/identity"
import { routeThread } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const { id, threadId } = await routeThread(event)
  const version = Number(event.url.searchParams.get("v")) || undefined
  const [drop, who] = await Promise.all([findDropAt(id, version, event), requireIdentity(event)])
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const [thread] = await withAuthorEmails(await listComments(drop, readerOf(who, null), { id: threadId }), drop, who)
  if (!thread) throw new HTTPError({ status: 404, statusText: "No comment thread with that id on this drop." })
  return thread
})
