import { accessOperation } from "../../utils/inbox-operations"
import { INBOX_DATA } from "../inbox"
import { inboxTool } from "../inbox-tool"

export default inboxTool(accessOperation, ({ output }) => ({
  text: `${INBOX_DATA}\n${JSON.stringify(output)}`,
  structuredContent: output,
}))
