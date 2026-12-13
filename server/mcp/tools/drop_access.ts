import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import { AccessInput, dropAccess } from "../../utils/drop-access"
import { requireIdentity } from "../../utils/identity"
import { INBOX_DATA } from "../inbox"

export default defineMcpTool({
  name: "drop_access",
  title: "Invite someone or respond to a Drop invitation or comment request",
  description: `Only on request. Keep link sharing unchanged. With dropId, owners search contacts (people), list grants (list), invite by userId or exact email (to, role view/comment), or revoke by userId. Confirm recipient and role. Report delivery separately; retries reuse pending/accepted invitations. Readers request commenting (request). Accept or ignore with Inbox itemId instead. ${INBOX_DATA}`,
  inputSchema: toStandardJsonSchema(AccessInput),
  handler: async (input, event) => {
    const result = await dropAccess(event, await requireIdentity(event), input)
    return {
      content: [{ type: "text" as const, text: `${INBOX_DATA}\n${JSON.stringify(result)}` }],
      structuredContent: result,
    }
  },
})
