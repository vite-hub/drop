import { defineHandler, HTTPError } from "vite-hub/server"
import { listComments, readerOf, withAuthorEmails } from "../../../../utils/comments"
import { findDropAt, permissions } from "../../../../utils/drops"
import { requireIdentity } from "../../../../utils/identity"
import { siteItems } from "../../../../utils/review"
import { routeThread } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const { id, threadId } = await routeThread(event)
  const version = Number(event.url.searchParams.get("v")) || undefined
  const [drop, who] = await Promise.all([findDropAt(id, version, event), requireIdentity(event)])
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const reader = readerOf(who, null)
  const selection = { id: threadId }
  const [thread] = await withAuthorEmails(await listComments(drop, reader, selection), drop, who)
  if (!thread) throw new HTTPError({ status: 404, statusText: "No comment thread with that id on this drop." })
  if (drop.kind !== "site") return thread
  const [item] = await siteItems(drop, reader, event.url.origin, { selection })
  const screenshotUrl = item?.markedScreenshot ?? item?.screenshot?.url
  return { ...thread, siteUrl: drop.siteUrl, ...(screenshotUrl ? { screenshotUrl } : {}) }
})
