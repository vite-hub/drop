import { assertBodySize, defineHandler, readBody } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { callInbox, sendOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 64 * 1024)
  event.res.headers.set("Cache-Control", "no-store")
  const { output } = await callInbox(event, who, "http", sendOperation, await readBody(event))
  return output
})
