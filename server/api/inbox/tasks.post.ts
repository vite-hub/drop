import { assertBodySize, defineHandler, readBody } from "vite-hub/server"
import { MAX_FILE_BYTES } from "#shared/schemas"
import { requireIdentity } from "../../utils/identity"
import { callInbox, taskOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, MAX_FILE_BYTES)
  event.res.headers.set("Cache-Control", "no-store")
  const { output } = await callInbox(event, who, "http", taskOperation, await readBody(event))
  return output
})
