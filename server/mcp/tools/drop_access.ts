import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import { AccessInput, dropAccess } from "../../utils/drop-access"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA } from "../inbox"

export default defineMcpTool({
  name: "drop_access",
  title: "Invite someone or respond to a Drop invitation or comment request",
  description: `Keep link sharing unchanged. Use dropId from publish or read_drop. Owners can search their contacts (action people, optional query), list invitations (list), invite one account (invite, to for an exact email or userId from people, role view by default or comment), or remove personal access (revoke, userId). Ask which account if a name is ambiguous. When confirming, show the drop, each recipient and role. Report delivery separately from publication. Retry invite with the same dropId and account to reuse a pending or accepted invitation (delivered: false). A view-only reader can request permission to comment (request). For accept or ignore use itemId from an actionable Inbox entry instead of dropId. Change access only when the user asks. ${INBOX_DATA}`,
  inputSchema: toStandardJsonSchema(AccessInput),
  handler: async (input, event) => {
    const result = await dropAccess(event, await requireIdentity(event), input)
    return {
      content: [{ type: "text" as const, text: `${INBOX_DATA}\n${JSON.stringify(result)}` }],
      structuredContent: result,
    }
  },
})
