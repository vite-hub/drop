import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { inboxConversation } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"

export default defineMcpTool({
  name: "inbox_conversation",
  title: "Read a message thread",
  description: `A message thread from the Inbox, oldest first, with what both sides wrote. Pass the conversation id of an Inbox item or of a notify_user result. Answer it with inbox_reply. ${INBOX_DATA}`,
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      id: v.pipe(v.string(), v.minLength(1), v.description("The conversation id.")),
    }),
  ),
  handler: async ({ id }, event) => {
    const who = await requireIdentity(event)
    const { items } = await inboxConversation(event, who, id)
    return {
      content: [
        {
          type: "text" as const,
          text: `${INBOX_DATA}\n${items.length ? inboxLines(items, event.url.origin, { whole: true }) : "No messages in this conversation."}`,
        },
      ],
      structuredContent: { items: items.map((item) => inboxItem(item, event.url.origin)) },
    }
  },
})
