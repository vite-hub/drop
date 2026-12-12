import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { followInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "inbox_follow",
  title: "Follow or unfollow a folder",
  description:
    "Follow a folder to receive its new comments or pass follow: false to stop. Change a subscription only at the user's request. Get folder ids from list_folders and current subscriptions from inbox_list.",
  annotations: { idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      folderId: v.pipe(v.string(), v.minLength(1), v.description("The folder's id, from list_folders.")),
      follow: v.optional(v.pipe(v.boolean(), v.description("false to unfollow. Default true.")), true),
    }),
  ),
  handler: async ({ folderId, follow }, event) => {
    const who = await requireIdentity(event)
    await followInbox(event, who, folderId, follow)
    return {
      content: [
        {
          type: "text" as const,
          text: follow
            ? `Following folder ${folderId}. Its activity reaches the user's Inbox.`
            : `Unfollowed folder ${folderId}. Mentions and replies still reach the Inbox.`,
        },
      ],
      structuredContent: { folderId, following: follow },
    }
  },
})
