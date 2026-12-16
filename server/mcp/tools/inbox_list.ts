import { listInboxOperation } from "../../utils/inbox-operations"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"
import { inboxTool } from "../inbox-tool"

export default inboxTool(listInboxOperation, ({ output: page }, { unread }, origin) => {
  const { items } = page
  const text = items.length
    ? `${inboxLines(items, origin)}${page.next ? `\nOlder items: call again with cursor=${page.next}` : ""}`
    : `${unread ? "Nothing unread" : "The Inbox is empty"}${page.next ? ` on this page. Older items: call again with cursor=${page.next}.` : "."}`
  return {
    text: `${INBOX_DATA}\n${text}`,
    structuredContent: {
      items: items.map((item) => inboxItem(item, origin)),
      following: page.following,
      queues: page.followedFolders.filter((folder) => folder.queue).map((folder) => folder.id),
      ...(page.next ? { next: page.next } : {}),
    },
  }
})
