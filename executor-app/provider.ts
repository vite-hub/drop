import { defineProvider, oauth2 } from "apps"
import { mcpHealth } from "apps/mcp"

export const DROP_ORIGIN = "https://drop.vitehub.dev"

const MCP_URL = `${DROP_ORIGIN}/mcp`

export const provider = defineProvider({
  name: "Drop",
  hosts: [new URL(DROP_ORIGIN).host],
  auth: {
    oauth2: oauth2({ discover: MCP_URL, scopes: ["offline_access"] }),
  },
  health: (check) => mcpHealth(check, target(check.account)),
})

export const target = (account: { readonly fields: { readonly access_token: string } }) => ({
  url: MCP_URL,
  headers: { Authorization: `Bearer ${account.fields.access_token}` },
})
