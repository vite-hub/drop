import * as v from "valibot"
import { CommentReplySchema } from "#shared/schemas"

export const mentionFields = {
  mentions: v.pipe(
    CommentReplySchema.entries.mentions,
    v.description("IDs from list_mention_targets. Include each @username in the text. Text alone sends no mention."),
  ),
  requestId: v.pipe(
    CommentReplySchema.entries.requestId,
    v.description("A new UUID per message. Reuse it to retry the same write without sending twice."),
  ),
}
