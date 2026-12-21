import * as v from "valibot"
import { CommentReplySchema } from "#shared/schemas"

export const AgentKey = v.pipe(
  v.string(),
  v.uuid(),
  v.description("Private random UUID per session. Reuse for agent_mentions and writes."),
)

export const mentionFields = {
  agentKey: v.optional(AgentKey),
  mentions: v.pipe(
    CommentReplySchema.entries.mentions,
    v.description(
      "IDs from list_mention_targets. Include each @username in the text or @name if username is unset. Text alone sends no mention.",
    ),
  ),
  requestId: v.pipe(
    CommentReplySchema.entries.requestId,
    v.description("A new UUID per message. Reuse it to retry the same write without sending twice."),
  ),
}
