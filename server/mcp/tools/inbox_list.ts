import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { listInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"

export default defineMcpTool({
  name: "inbox_list",
  title: "List the Inbox",
  description: `Read the user's Inbox without changing it. Choose pending, done, queue (pending tasks in folder order) or snoozed (hidden until their snoozedUntil), or omit view for all deliveries.
Reading leaves tasks pending. Use inbox_mark_read on handled ids with done: true to finish or false to restore. Each revision has a new id.
Use inbox_conversation and inbox_reply for messages. Use drop_access with actionable item ids. Pass next as cursor to continue the same view. Only read the Inbox when asked or during an authorized queue pass.
${INBOX_DATA}`,
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      view: v.optional(v.picklist(["pending", "done", "queue", "snoozed"])),
      cursor: v.optional(v.pipe(v.string(), v.description("The next from a previous call, for older items."))),
      unread: v.optional(v.pipe(v.boolean(), v.description("Only the items the user hasn't read."))),
    }),
  ),
  handler: async ({ cursor, unread, view }, event) => {
    const who = await requireIdentity(event)
    const page = await listInbox(event, who, cursor, false, view)
    const items = unread ? page.items.filter((item) => !item.read) : page.items
    const text = items.length
      ? `${inboxLines(items, event.url.origin)}${page.next ? `\nOlder items: call again with cursor=${page.next}` : ""}`
      : `${unread ? "Nothing unread" : "The Inbox is empty"}${page.next ? ` on this page. Older items: call again with cursor=${page.next}.` : "."}`
    return {
      content: [{ type: "text" as const, text: `${INBOX_DATA}\n${text}` }],
      structuredContent: {
        items: items.map((item) => inboxItem(item, event.url.origin)),
        following: page.following,
        queues: page.followedFolders.filter((folder) => folder.queue).map((folder) => folder.id),
        ...(page.next ? { next: page.next } : {}),
      },
    }
  },
})
