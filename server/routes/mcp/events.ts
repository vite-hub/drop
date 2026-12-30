import { defineHandler } from "vite-hub/server"
import { logMcpRequest } from "../../mcp"
import { listenerMcp } from "../../mcp/listener"

export default defineHandler(async (event) => {
  await logMcpRequest(event)
  return listenerMcp(event)
})
