import { notifyOperation } from "../../utils/inbox-operations"
import { inboxTool } from "../inbox-tool"

export default inboxTool(notifyOperation, ({ output }) => ({
  structuredContent: {
    id: output.id,
    ...(output.conversationId ? { conversationId: output.conversationId } : {}),
    ...("phones" in output ? { phones: output.phones } : {}),
  },
}))
