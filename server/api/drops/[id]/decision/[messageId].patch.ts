import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { findDrop, permissions } from "../../../../utils/drops"
import { requireIdentity } from "../../../../utils/identity"
import { routeMessage } from "../../../../utils/params"
import { MAX_ANSWER_TEXT, MentionsSchema } from "#shared/schemas"
import { editAnswerMessage } from "../../../../utils/decisions"

const Body = v.strictObject(
  { body: v.pipe(v.string(), v.maxLength(MAX_ANSWER_TEXT)), mentions: v.optional(MentionsSchema) },
  "Send { body: the message's new words, mentions?: selected user IDs }, or an empty body to remove it.",
)

export default defineValidatedHandler({
  validate: { body: Body },
  async handler(event) {
    const { id, messageId } = await routeMessage(event)
    const who = await requireIdentity(event)
    const drop = await findDrop(id, event)
    if (!drop || !permissions(drop, who).view)
      throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
    const { body, mentions } = await event.req.json()
    return editAnswerMessage(event, drop, who, messageId, body, mentions)
  },
})
