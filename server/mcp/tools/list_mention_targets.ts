import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { HTTPError } from "vite-hub/server"
import { mentionTargets } from "../../utils/comments"
import { permissions } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { findDropOrSite } from "../../utils/review"

export default defineMcpTool({
  name: "list_mention_targets",
  title: "Find people to mention",
  description: "Find who you can @mention on a drop. Omit query to include your own user (self).",
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    toolInput({
      id: v.string(),
      query: v.optional(v.pipe(v.string(), v.maxLength(80), v.description("Name or username.")), ""),
    }),
  ),
  handler: async ({ id, query }, event) => {
    const who = await requireIdentity(event)
    const { drop } = await findDropOrSite(id, who, event)
    if (!drop || !permissions(drop, who).comment)
      throw new HTTPError({ status: 404, message: "No drop you can comment on." })
    const found = await mentionTargets(drop, who, query.trim().replace(/^@/, ""))
    const people = found.map((person) => ({ ...person, ...(person.id === who.userId ? { self: true } : {}) }))
    return {
      content: [{ type: "text" as const, text: JSON.stringify(people) }],
      structuredContent: { id: drop.id, people },
    }
  },
})
