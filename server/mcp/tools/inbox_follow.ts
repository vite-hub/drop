import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { InboxFollowSchema } from "#shared/schemas"
import { followInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "inbox_follow",
  title: "Follow or unfollow a folder or site review",
  description:
    "Follow comments on a folder or site review. A wildcard review includes all matching previews. Supply either dropId or folderId. With queue: true, show the direct documents of a folder the user owns as tasks instead. Moving a document out removes its task. Pass follow: false to stop. Change a subscription only at the user's request. Get folder ids from list_folders and current subscriptions from inbox_list.",
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      ...InboxFollowSchema.entries,
      follow: v.optional(v.pipe(v.boolean(), v.description("false to unfollow. Default true.")), true),
    }),
  ),
  handler: async (input, event) => {
    const who = await requireIdentity(event)
    const result = await followInbox(event, who, input)
    const { follow, dropId, folderId } = input
    const id = dropId ?? folderId
    const queued = follow && result.queue === true
    return {
      content: [
        {
          type: "text" as const,
          text: follow
            ? queued
              ? `Showing the documents in ${id} as Inbox tasks.`
              : `Following comments on ${id}.`
            : `Unfollowed ${id}. Mentions and replies still reach the Inbox.`,
        },
      ],
      structuredContent: { ...(dropId ? { dropId } : { folderId }), following: follow, queue: queued },
    }
  },
})
