import { webPush } from "vite-hub/web-push"
import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"

export default defineHandler(async (event) => {
  await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  const [error, publicKey] = await webPush.publicKey()
  if (error) throw error
  return { publicKey }
})
