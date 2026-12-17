import { serveMcpOAuthDiscovery } from "vite-hub/auth/mcp"
import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  const { pathname } = event.url
  if (pathname.startsWith("/d/") && pathname.includes("/.well-known/"))
    return (await import("../utils/hub-skills")).serveHubSkills(event)
  if (!pathname.startsWith("/.well-known/")) return
  const [{ serveSkills }, { default: settings, resolveSkillPath }, { MCP_SERVER_INFO }] = await Promise.all([
    import("vite-hub/skills"),
    import("../skills"),
    import("#shared/mcp"),
  ])
  const resolved = await resolveSkillPath(pathname)
  if (resolved !== pathname) return Response.redirect(new URL(resolved + event.url.search, event.url), 308)
  return (
    (await serveSkills(event.req, settings.enabled)) ??
    serveMcpOAuthDiscovery(event.req, {
      resourceName: MCP_SERVER_INFO.title,
      resourceDocumentation: `${event.url.origin}/docs/agents`,
    })
  )
})
