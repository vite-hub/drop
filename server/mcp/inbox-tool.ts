import { defineMcpTool } from "nitro-mcp-toolkit"
import { toolOf } from "whocalls/mcp"
import type { H3Event } from "vite-hub/server"
import { requireIdentity } from "../utils/identity"
import { callInbox, type inboxRegistry } from "../utils/inbox-operations"

type Operation = (typeof inboxRegistry.operations)[number]
type Called<Op extends Operation> = Awaited<ReturnType<typeof callInbox<Op>>>

interface Presentation {
  text?: string
  structuredContent: Record<string, unknown>
}

export function inboxTool<Op extends Operation>(
  op: Op,
  present: (result: Called<Op>, input: Parameters<Op["run"]>[0], origin: string) => Presentation,
) {
  const tool = toolOf(op)
  if (!tool) throw new Error(`${op.name} has no MCP tool.`)
  return defineMcpTool({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    annotations: tool.annotations,
    inputSchema: op.input,
    handler: async (input: Parameters<Op["run"]>[0], event: H3Event) => {
      const who = await requireIdentity(event)
      const result = await callInbox(event, who, "mcp", op, input)
      const { text = result.message ?? "", structuredContent } = present(result, input, event.url.origin)
      return { content: [{ type: "text" as const, text }], structuredContent }
    },
  })
}
