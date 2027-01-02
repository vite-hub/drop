import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  if (!["GET", "HEAD"].includes(event.req.method) || event.url.pathname !== "/") return

  event.res.headers.append("Vary", "Accept")

  const { acceptsMarkdown } = await import("vite-hub/content/markdown")
  if (acceptsMarkdown(event.req.headers.get("accept"))) {
    const { default: agents } = await import("../routes/agents.md.get")
    event.res.headers.set("Content-Type", "text/markdown; charset=utf-8")
    const body = agents(event)
    return event.req.method === "HEAD" ? new Response(null, { headers: event.res.headers }) : body
  }
})
