import { defineProvider, oauth2 } from "apps"
import { mcpHealth } from "apps/mcp"

/** The Drop this app talks to. Self-hosters: change this one line to your own Drop's origin. */
export const DROP_ORIGIN = "https://drop.vitehub.dev"

const MCP_URL = `${DROP_ORIGIN}/mcp`

export const provider = defineProvider({
  name: "Drop",
  // Credentials are only ever sent to Drop itself.
  hosts: [new URL(DROP_ORIGIN).host],
  auth: {
    oauth2: oauth2({ discover: MCP_URL }),
  },
  // Check an account by connecting to the server with it and listing its tools.
  health: (check) => mcpHealth(check, target(check.account)),
})

/** The URL and headers one account's requests use. */
export const target = (account: { readonly fields: { readonly access_token: string } }) => ({
  url: MCP_URL,
  headers: { Authorization: `Bearer ${account.fields.access_token}` },
})
