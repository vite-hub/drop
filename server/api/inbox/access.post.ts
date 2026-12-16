import { assertBodySize, defineHandler, readBody } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { accessOperation, callInbox } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 2048)
  event.res.headers.set("Cache-Control", "no-store")
  const { output } = await callInbox(event, who, "http", accessOperation, await readBody(event))
  return output
})
