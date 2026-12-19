import { defineConsoleAuthorize } from "vite-hub/console/auth"
import { H3Event } from "vite-hub/server"

export default defineConsoleAuthorize(async (context) => {
  const { contentHost } = await import("./utils/content-origin")
  if (contentHost(new H3Event(context.request))) return new Response(null, { status: 404 })
  switch (context.via) {
    case "console": {
      const { consoleAccount } = await import("./utils/console-account")
      const account = await consoleAccount(context.user)
      if (account?.role !== "admin") {
        // Workaround: vite-hub/vitehub#7022
        if (
          !context.surface &&
          context.request.method === "POST" &&
          new URL(context.request.url).pathname === "/_vitehub/rpc/site.access"
        ) {
          return { sections: ["site", "comments"], grants: ["comments-read", "comments-write"] }
        }
        const sections = ["site", "comments:read"]
        const { editsCommentFields } = await import("./utils/console-comment-fields")
        if (account && (await editsCommentFields(account.id))) sections.push("comment-fields")
        return { sections }
      }
      return true
    }
    case "cli":
      return true
    case "agent":
      return { sections: ["comment-fields:read"] }
    default:
      return true
  }
})
