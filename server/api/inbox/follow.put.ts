import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import { InboxFollowSchema } from "#shared/schemas"
import { requireIdentity } from "../../utils/identity"
import { followInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 1024)
  return followInbox(event, who, await readValidatedBody(event, InboxFollowSchema))
})
