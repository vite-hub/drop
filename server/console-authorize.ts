import { canAppointFirstAdmin } from "vite-hub/auth/server"
import { defineConsoleAuthorize } from "vite-hub/console/auth"
import { H3Event } from "vite-hub/server"
import { contentHost } from "./utils/content-origin"

async function isSiteAccessHandoff(request: Request) {
  if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/_vitehub/rpc") || !request.body) {
    return false
  }
  const limit = 4096
  if (Number(request.headers.get("content-length")) > limit) return false
  const reader = request.clone().body?.getReader()
  if (!reader) return false
  try {
    const bytes = new Uint8Array(limit)
    let length = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.byteLength > limit) return false
      bytes.set(value, length)
      length += value.byteLength
    }
    const call: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
    return (
      typeof call === "object" &&
      call !== null &&
      "t" in call &&
      call.t === "q" &&
      "m" in call &&
      call.m === "site.access"
    )
  } catch {
    return false
  } finally {
    void reader.cancel().catch(() => {})
  }
}

export default defineConsoleAuthorize(async (context) => {
  if (contentHost(new H3Event(context.request))) return new Response(null, { status: 404 })
  switch (context.via) {
    case "console": {
      const { consoleAccount } = await import("./utils/console-account")
      const account = await consoleAccount(context.user)
      if (account?.role !== "admin") {
        // Workaround: vite-hub/vitehub#7022
        if (!context.surface && (await isSiteAccessHandoff(context.request))) {
          return { sections: ["site", "comments"], grants: ["comments-read", "comments-write"] }
        }
        const sections = ["site", "comments:read"]
        const { editsCommentFields } = await import("./utils/console-comment-fields")
        if (account && (await editsCommentFields(account.id))) sections.push("comment-fields")
        if (await canAppointFirstAdmin(context)) sections.push("auth")
        return { sections }
      }
      return true
    }
    case "cli":
      return true
    case "agent":
      return false
    default:
      return true
  }
})
