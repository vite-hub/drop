export const MCP_CLIENT_IDS = ["claude", "claudeai", "chatgpt", "codex", "cursor", "vscode", "any"] as const
export type McpClient = (typeof MCP_CLIENT_IDS)[number]

export const MCP_CLIENTS: Record<McpClient, string> = {
  claude: "Claude Code",
  claudeai: "Claude",
  chatgpt: "ChatGPT",
  codex: "Codex",
  cursor: "Cursor",
  vscode: "VS Code",
  any: "Any client",
}

export function mcpSnippets(server: string): Record<McpClient, string> {
  return {
    claude: `claude mcp add --transport http --scope user drop ${server}`,
    claudeai: server,
    chatgpt: server,
    codex: `codex mcp add drop --url ${server}\ncodex mcp login drop`,
    cursor: `// ~/.cursor/mcp.json\n{\n  "mcpServers": {\n    "drop": { "url": "${server}" }\n  }\n}`,
    vscode: `// .vscode/mcp.json\n{\n  "servers": {\n    "drop": { "type": "http", "url": "${server}" }\n  }\n}`,
    any: `npx add-mcp ${server}`,
  }
}

export const MCP_FIRST_PROMPT = "Write a one-page plan for what we're building next and drop it for review."

export const MCP_HINTS: Record<McpClient, string> = {
  claude: "Run /mcp in Claude Code and select drop to sign in.",
  claudeai: "In Claude: Settings → Connectors → Add custom connector. Name it Drop, paste this URL, and click Connect.",
  chatgpt: "In ChatGPT: Plugins → Add → Custom MCP server. Name it Drop, paste this URL with OAuth, and click Create.",
  codex: "Login opens Drop in your browser.",
  cursor: "Click “Needs login” next to drop in Cursor to sign in.",
  vscode: "VS Code prompts you to sign in on first use.",
  any: "Your client opens Drop in your browser on first connection.",
}
