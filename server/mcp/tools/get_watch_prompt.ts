import { defineMcpTool } from "nitro-mcp-toolkit"
import { watchDefinition } from "../prompts/watch"

export default defineMcpTool({
  name: "get_watch_prompt",
  title: "Get the watch prompt",
  description:
    "Get the watch prompt for named drops, a folder or your latest drop when prompts/get is unavailable. Keep the subscription URL private.",
  annotations: { readOnlyHint: true },
  ...watchDefinition,
})
