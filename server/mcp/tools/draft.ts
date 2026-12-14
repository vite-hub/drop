import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import { AGENT_DRAFT_IDLE_MS, AgentDraftInput, writeAgentDraft } from "../../utils/agent-drafts"
import { requireIdentity } from "../../utils/identity"

export default defineMcpTool({
  name: "draft",
  title: "Show a draft of a doc's next version",
  description: `While you write the next version of a Markdown doc you published, show it to the people reading the doc as you write: every so often, such as after each section, call draft with previous, the base you will publish on, the whole Markdown so far, and agent as in publish. Readers see the draft live and the link keeps the published version until you publish. Then publish with previous and base as usual: that removes the draft. A draft nobody updates for ${AGENT_DRAFT_IDLE_MS / 60_000} minutes goes away. Only a doc you can publish to takes a draft, and a first version takes none: publish it. A Drop without Realtime refuses drafts: publish instead.`,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(AgentDraftInput),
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
