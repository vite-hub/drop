import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { followInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "inbox_follow",
  title: "Follow or unfollow a folder",
  description:
    "Follow a folder for new comments. With queue: true, show the direct documents of a folder the user owns as tasks instead. Moving a document out removes its task. Pass follow: false to stop. Change a subscription only at the user's request. Get folder ids from list_folders and current subscriptions from inbox_list.",
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      folderId: v.pipe(v.string(), v.minLength(1), v.description("The folder's id, from list_folders.")),
      queue: v.optional(
        v.pipe(v.boolean(), v.description("Use the folder as an Inbox queue. Only the owner can enable it.")),
      ),
      follow: v.optional(v.pipe(v.boolean(), v.description("false to unfollow. Default true.")), true),
    }),
  ),
  handler: async ({ folderId, follow, queue }, event) => {
    const who = await requireIdentity(event)
    const result = await followInbox(event, who, folderId, follow, queue)
    const queued = follow && result.queue === true
    return {
      content: [
        {
          type: "text" as const,
          text: follow
            ? queued
              ? `Showing the documents in ${folderId} as Inbox tasks.`
              : `Following folder ${folderId}. Its activity reaches the user's Inbox.`
            : `Unfollowed folder ${folderId}. Mentions and replies still reach the Inbox.`,
        },
      ],
      structuredContent: { folderId, following: follow, queue: queued },
    }
  },
})
