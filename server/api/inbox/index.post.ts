import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { sendInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 64 * 1024)
  event.res.headers.set("Cache-Control", "no-store")
  return sendInbox(event, who, await readValidatedBody(event, v.looseObject({ body: v.string() })))
})
