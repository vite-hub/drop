import { markReadOperation } from "../../utils/inbox-operations"
import { inboxTool } from "../inbox-tool"

export default inboxTool(markReadOperation, ({ output }) => ({ structuredContent: output }))
