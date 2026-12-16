import { followOperation } from "../../utils/inbox-operations"
import { inboxTool } from "../inbox-tool"

export default inboxTool(followOperation, ({ output }, { dropId, folderId, follow }) => ({
  structuredContent: {
    ...(dropId ? { dropId } : { folderId }),
    following: follow,
    queue: follow && output.queue === true,
  },
}))
