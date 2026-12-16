import { assertBodySize, defineHandler, readBody } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { callInbox, followOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 1024)
  const { output } = await callInbox(event, who, "http", followOperation, await readBody(event))
  return output
})
