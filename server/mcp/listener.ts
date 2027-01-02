import { createMcpHandler } from "nitro-mcp-toolkit"
import { MCP_SERVER_INFO } from "#shared/mcp"
import { listenerSubscriber } from "../utils/agent-listeners"
import { mcpEvents } from "../utils/mcp-events"
import { requestLog } from "../utils/logs"

export const listenerMcp = createMcpHandler(
  { ...MCP_SERVER_INFO, origin: false, tools: [] },
  {
    extensionPlugins: [
      mcpEvents(async (event, key) => {
        const subscriber = await listenerSubscriber(event, key)
        if (!("refused" in subscriber)) requestLog(event)?.set({ mcp: { auth: { result: "ok" } } })
        return subscriber
      }),
    ],
  },
)
