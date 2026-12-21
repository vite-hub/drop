import { AgentKey } from "../mentions"
import { sessionHash } from "../../utils/agent-mentions"
import { agentMetadata } from "#shared/agent"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { publishInput, PublishInput } from "../../utils/publish"
import { quotaToolResult } from "../../utils/quotas"
import { findDrop } from "../../utils/drops"
import { activityStart } from "../../utils/activity"
import { ownWatch, watchLine } from "../../utils/watch"

export default defineMcpTool({
  name: "publish",
  title: "Publish a drop",
  description:
    "Publish or update Drop content (markdown, html, app, file, site, board or link). Prefer note for links/sites, changelog otherwise. For revisions pass previous and base from read_drop. Reread on conflict. Use edits for small Markdown/HTML changes. Send changed app files with removes for deletions, or a complete archive without removes. Share the relevant ?path= link. Before naming screenshots use before-after-evidence/scripts/compress-screenshot.py if available. Prefer smaller compatible lossless WebP, otherwise keep originals. For Markdown images list filenames in images, reference ./<name> and upload each to its uploadUrl with curl --fail-with-body -T. Never repeat a successful publish.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  inputSchema: toStandardJsonSchema(
    v.pipe(
      v.object({ ...PublishInput.entries, agentKey: v.optional(AgentKey) }),
      v.metadata({
        anyOf: [{ required: ["note"] }, { required: ["changelog"] }],
      }),
    ),
  ),
  handler: async ({ agentKey, ...input }, event) =>
    quotaToolResult(async () => {
      const caller = await requireIdentity(event)
      const who = agentKey ? { ...caller, agentKeyHash: await sessionHash(caller, agentKey) } : caller
      const start = await activityStart()
      const { text, result } = await publishInput(who, input, event)
      const drop = "id" in result ? await findDrop(result.id, event) : undefined
      const watch = drop && (await ownWatch(event, drop, who, start, agentMetadata(input.agent)?.harness))
      return {
        content: [
          {
            type: "text" as const,
            text: watch ? `${text}\n\n${watchLine(watch)}` : text,
          },
        ],
        structuredContent: watch ? { ...result, watch } : result,
      }
    }),
})
