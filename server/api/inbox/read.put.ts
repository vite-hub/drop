import { assertBodySize, defineHandler, readBody } from "vite-hub/server"
import { deliveryKey } from "../../utils/delivery"
import { requireIdentity } from "../../utils/identity"
import { callInbox, markReadOperation } from "../../utils/inbox-operations"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  deliveryKey(event, who)
  assertBodySize(event, 64 * 1024)
  await callInbox(event, who, "http", markReadOperation, await readBody(event))
  return { ok: true }
})
