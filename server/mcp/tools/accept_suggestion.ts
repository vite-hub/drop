import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { findCommentByNumber } from "../../utils/comments"
import { findDropByRef, toSummary } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { noticeComments } from "../../utils/presence"
import { acceptSuggestion } from "../../utils/suggestions"
import { dropLine, mcpDrop } from "../format"

export default defineMcpTool({
  name: "accept_suggestion",
  title: "Accept a suggestion",
  description:
    "Apply a Markdown suggestion by comment number. It replaces or deletes the selected words, publishes a version and resolves the comment. The words must occur exactly once. Read again before further edits.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  inputSchema: toStandardJsonSchema(
    toolInput({
      agent: v.optional(WriterAgentInput),
      id: v.pipe(v.string(), v.description("Drop id, or its link.")),
      comment: v.pipe(
        v.number(),
        v.integer(),
        v.minValue(1),
        v.description("The suggestion's comment number, from read_drop."),
      ),
    }),
  ),
  handler: async ({ id, comment: n, agent }, event) => {
    const who = await requireIdentity(event)
    const drop = await findDropByRef(id, event)
    if (!drop) throw new HTTPError({ status: 404, message: `No drop with id ${id} you can edit.` })
    const comment = await findCommentByNumber(drop, n)
    if (!comment) throw new HTTPError({ status: 404, message: `No comment #${n} on this drop.` })
    const { version, resolved } = await acceptSuggestion(drop, comment, who, event, agentMetadata(agent))
    const next = mcpDrop(toSummary(version), event.url.origin)
    await noticeComments(event, drop, [comment])
    const status = resolved ? "" : "\nThe thread changed and stayed open. Read the replies before resolving it."
    return {
      content: [
        { type: "text" as const, text: `Accepted suggestion #${n} as v${next.version}:\n${dropLine(next)}${status}` },
      ],
      structuredContent: { ...next, resolved },
    }
  },
})
