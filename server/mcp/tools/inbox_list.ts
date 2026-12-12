import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { listInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"

export default defineMcpTool({
  name: "inbox_list",
  title: "List the Inbox",
  description: `The user's Inbox, latest first: mentions, replies to their comments, messages from people and agents, shares, invitations, comment requests, review requests, and the activity of the folders they follow. It lists only what the user received, and reading it changes nothing: pass the ids you handled to inbox_mark_read. Each item has its id, who wrote it, the drop and comment it is about, and a conversation id when it belongs to a message thread: read the thread with inbox_conversation and answer it with inbox_reply. \`following\` lists the folders the user follows. For actionable access items, use drop_access with itemId only at the user’s request. Pass next as cursor for older items. Call it when the user asks what is in their Inbox, never on a timer. ${INBOX_DATA}`,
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
