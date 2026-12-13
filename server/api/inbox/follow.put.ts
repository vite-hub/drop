import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { followInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 1024)
  const { folderId, follow, queue } = await readValidatedBody(
    event,
    v.object({
      folderId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
      follow: v.boolean(),
      queue: v.optional(v.boolean()),
    }),
  )
  return followInbox(event, who, folderId, follow, queue)
})
