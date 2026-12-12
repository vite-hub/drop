import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { readInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 64 * 1024)
  const { ids } = await readValidatedBody(event, v.object({ ids: v.array(v.string()) }))
  return readInbox(event, who, ids)
})
