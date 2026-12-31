import { registerWriter } from "../../utils/agent-mentions"
import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { HTTPError } from "vite-hub/server"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { CommentSchema } from "#shared/schemas"
import { findDropByRef, permissions, requireBase } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { postComment } from "../../utils/post-comment"
import { mentionFields } from "../mentions"

export default defineMcpTool({
  name: "comment",
  title: "Start a comment",
  description:
    "Start a Markdown review thread. Pass base from read_drop. Quote exact words to suggest a replacement (empty deletes).",
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: toStandardJsonSchema(
    toolInput({
      id: v.string(),
      base: v.pipe(v.number(), v.integer(), v.minValue(1)),
      body: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
      quote: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(2000))),
      suggestion: v.optional(v.pipe(v.string(), v.maxLength(2000))),
      ...mentionFields,
      agent: WriterAgentInput,
    }),
  ),
  handler: async ({ id, base, agentKey, ...fields }, event) => {
    const who = await requireIdentity(event)
    const drop = await findDropByRef(id, event)
    if (!drop || drop.kind !== "markdown" || !permissions(drop, who).comment)
      throw new HTTPError({ status: 404, message: "No Markdown doc you can comment on." })
    requireBase(drop.head ?? drop, base)
    if (drop.head) throw new HTTPError({ status: 409, message: "Read the latest version before commenting." })
    const input = v.safeParse(CommentSchema, {
      ...fields,
      kind: fields.quote ? "text" : "page",
      selector: fields.quote ? "body" : "",
      ox: 0,
      oy: 0,
    })
    if (!input.success) throw new HTTPError({ status: 400, message: input.issues[0].message })
    const writer = await registerWriter(who, drop.id, agentKey, agentMetadata(fields.agent)?.harness)
    const saved = await postComment(event, drop, writer, input.output)
    return {
      content: [{ type: "text" as const, text: `Posted comment #${saved.n} on v${saved.version}.` }],
      structuredContent: { id: drop.id, comment: saved.n, messageId: saved.messageId },
    }
  },
})
