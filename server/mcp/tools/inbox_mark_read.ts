import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { INBOX_MAX_IDS } from "#shared/inbox"
import { readInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "inbox_mark_read",
  title: "Mark Inbox items read",
  description:
    "Mark the Inbox items you name as read, by id from inbox_list or inbox_conversation. Only the ones the user asked you to handle or that you actually dealt with: it changes what the user sees as new. Never mark the whole Inbox to clear it.",
  annotations: { idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      ids: v.pipe(v.array(v.pipe(v.string(), v.minLength(1))), v.minLength(1), v.maxLength(INBOX_MAX_IDS)),
    }),
  ),
  handler: async ({ ids }, event) => {
    const who = await requireIdentity(event)
    const unique = [...new Set(ids)]
    await readInbox(event, who, unique)
    return {
      content: [
        {
          type: "text" as const,
          text: `Marked ${unique.length} Inbox ${unique.length === 1 ? "item" : "items"} read.`,
        },
      ],
      structuredContent: { read: unique },
    }
  },
})
