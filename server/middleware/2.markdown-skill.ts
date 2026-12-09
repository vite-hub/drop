import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  if (event.req.method !== "GET" || event.url.pathname !== "/") return

  event.res.headers.append("Vary", "Accept")

  if (event.req.headers.get("accept")?.includes("text/markdown")) {
    const { default: agents } = await import("../routes/agents.md.get")
    event.res.headers.set("Content-Type", "text/markdown; charset=utf-8")
    return agents(event)
  }
})
