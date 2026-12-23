import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  const { pathname } = event.url
  if (!pathname.startsWith("/d/") && !pathname.startsWith("/f/")) return
  const { checkDropAccess } = await import("../utils/drop-access")
  return checkDropAccess(event)
})
