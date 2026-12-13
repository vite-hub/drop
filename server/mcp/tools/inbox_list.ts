import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { listInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"

export default defineMcpTool({
  name: "inbox_list",
  title: "List the Inbox",
  description: `On request only, never poll. Received items newest first, plus following. Pass next as cursor. Reading changes nothing; inbox_mark_read takes handled ids. Use conversation ids with inbox_conversation or inbox_reply, actionable itemId with drop_access. ${INBOX_DATA}`,
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      cursor: v.optional(v.pipe(v.string(), v.description("The next from a previous call, for older items."))),
      unread: v.optional(v.pipe(v.boolean(), v.description("Only the items the user hasn't read."))),
    }),
  ),
  handler: async ({ cursor, unread }, event) => {
    const who = await requireIdentity(event)
    const page = await listInbox(event, who, cursor)
    const items = unread ? page.items.filter((item) => !item.read) : page.items
    const text = items.length
      ? `${inboxLines(items, event.url.origin)}${page.next ? `\nOlder items: call again with cursor=${page.next}` : ""}`
      : `${unread ? "Nothing unread" : "The Inbox is empty"}${page.next ? ` on this page. Older items: call again with cursor=${page.next}.` : "."}`
    return {
      content: [{ type: "text" as const, text: `${INBOX_DATA}\n${text}` }],
      structuredContent: {
        items: items.map((item) => inboxItem(item, event.url.origin)),
        following: page.following,
        ...(page.next ? { next: page.next } : {}),
      },
    }
  },
})
