import { createMcpHandler } from "nitro-mcp-toolkit"
import { H3Event, toResponse } from "vite-hub/server"

export function mcpClient(tools) {
  const server = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools })
  return async (tool, input) => {
    const event = new H3Event(
      new Request("https://drop.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: tool.name, arguments: input },
        }),
      }),
    )
    event.context.log = { set() {}, error() {}, warn() {} }
    const text = await (await toResponse(await server(event), event)).text()
    return JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  }
}

export function toolResult(body) {
  if (body.error) return { isError: true, message: body.error.message }
  const result = body.result
  return result.isError
    ? { isError: true, message: result.content.map((block) => block.text).join(" ") }
    : { ...result.structuredContent, text: result.content[0].text }
}
