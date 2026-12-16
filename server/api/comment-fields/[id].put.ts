import { defineValidatedHandler } from "vite-hub/server"
import * as v from "valibot"
import { setTeamCommentFields } from "../../utils/comment-fields"
import { requireIdentity } from "../../utils/identity"
import { routeId } from "../../utils/params"

export default defineValidatedHandler({
  validate: { body: v.object({ schema: v.unknown() }) },
  async handler(event) {
    return setTeamCommentFields(
      event,
      await requireIdentity(event),
      await routeId(event),
      (await event.req.json()).schema,
    )
  },
})
