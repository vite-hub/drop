import { AgentKey } from "../mentions"
import { openSession } from "../../utils/agent-listeners"
import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { publishInput, PublishInput } from "../../utils/publish"
import { quotaToolResult } from "../../utils/quotas"

export default defineMcpTool({
  name: "publish",
  title: "Publish a drop",
  description:
    "Publish or update Drop content (markdown, html, app, file, site, board or link). For clickable screens at requested sizes, follow the prototype skill. Always pass note (links/sites) or changelog (anything else). Revise with previous and base from read_drop. Reread on conflict. Use edits for small Markdown/HTML changes. With files, send changed app files and list deletions in removes. With archive, upload the complete build and omit removes. Share ?path= links. Before naming screenshots use before-after-evidence/scripts/compress-screenshot.py if available. Prefer smaller lossless WebP when compatible. List Markdown images in images, reference ./<name> and upload to each uploadUrl with curl --fail-with-body -T. Never repeat a successful publish.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  inputSchema: toStandardJsonSchema(
    v.pipe(
      toolInput({ ...PublishInput.entries, agentKey: v.optional(AgentKey) }),
      v.metadata({
        anyOf: [{ required: ["note"] }, { required: ["changelog"] }],
      }),
    ),
  ),
  handler: async ({ agentKey, ...input }, event) =>
    quotaToolResult(async () => {
      const caller = await requireIdentity(event)
      const who = agentKey ? { ...caller, agentKeyHash: await openSession(caller, agentKey) } : caller
      const { text, result } = await publishInput(who, input, event)
      return { content: [{ type: "text" as const, text }], structuredContent: result }
    }),
})
