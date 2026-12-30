import { createMcpHandler } from "nitro-mcp-toolkit"
import { MCP_SERVER_INFO } from "#shared/mcp"
import { listenerSubscriber } from "../utils/agent-listeners"
import { mcpEvents } from "../utils/mcp-events"

export const listenerMcp = createMcpHandler(
  { ...MCP_SERVER_INFO, origin: false, tools: [] },
  { extensionPlugins: [mcpEvents(listenerSubscriber)] },
)
