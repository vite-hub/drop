import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { INBOX_MAX_IDS } from "#shared/inbox"
import { readInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "inbox_mark_read",
  title: "Read, finish or restore Inbox items",
  description:
    "Mark specific ids from inbox_list as read. Set done only for work you verified or the user asked you to close or restore. This changes their personal Inbox and leaves shared comments open. On conflict, read the remaining items again. Never clear the whole Inbox.",
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      done: v.optional(v.pipe(v.boolean(), v.description("True finishes, false restores. Omit to mark read only."))),
      ids: v.pipe(v.array(v.pipe(v.string(), v.minLength(1))), v.minLength(1), v.maxLength(INBOX_MAX_IDS)),
    }),
  ),
  handler: async ({ ids, done }, event) => {
    const who = await requireIdentity(event)
    const unique = [...new Set(ids)]
    await readInbox(event, who, unique, done)
    const status = done === undefined ? "read" : done ? "done" : "pending"
    return {
      content: [
        {
          type: "text" as const,
          text: `Marked ${unique.length} Inbox ${unique.length === 1 ? "item" : "items"} ${status}.`,
        },
      ],
      structuredContent: { read: unique, done },
    }
  },
})
