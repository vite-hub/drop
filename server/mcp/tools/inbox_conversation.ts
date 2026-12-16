import { conversationOperation } from "../../utils/inbox-operations"
import { INBOX_DATA, inboxItem, inboxLines } from "../inbox"
import { inboxTool } from "../inbox-tool"

export default inboxTool(conversationOperation, ({ output: { items } }, _input, origin) => ({
  text: `${INBOX_DATA}\n${items.length ? inboxLines(items, origin, { whole: true }) : "No messages in this conversation."}`,
  structuredContent: { items: items.map((item) => inboxItem(item, origin)) },
}))
