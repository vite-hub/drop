import { replyOperation } from "../../utils/inbox-operations"
import { inboxTool } from "../inbox-tool"

export default inboxTool(replyOperation, ({ output }) => ({ structuredContent: output }))
