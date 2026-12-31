import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import { AGENT_DRAFT_IDLE_MS, AgentDraftInput, writeAgentDraft } from "../../utils/agent-drafts"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "draft",
  title: "Show a draft of a doc's next version",
  description: `Show readers a live draft of a Markdown revision. After each section send previous, base, the whole Markdown so far and agent. The link keeps the published version. Publishing with previous and base removes the draft. Idle drafts expire after ${AGENT_DRAFT_IDLE_MS / 60_000} minutes. For first versions or without Realtime, use publish.`,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(toolInput(AgentDraftInput.entries)),
  handler: async (input, event) => {
    const who = await requireIdentity(event)
    const draft = await writeAgentDraft(who, input, event)
    const result = { id: draft.id, rev: draft.rev, base: draft.base }
    return {
      content: [
        {
          type: "text" as const,
          text: `Draft ${draft.rev} of v${draft.base + 1} of ${draft.id} is live for its readers. Keep calling draft with the whole Markdown as you write, then publish with previous: ${draft.id} and base: ${draft.base}.`,
        },
      ],
      structuredContent: result,
    }
  },
})
