import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { vapidKeys } from "../../utils/push"

export default defineHandler(async (event) => {
  await requireIdentity(event)
  event.res.headers.set("Cache-Control", "no-store")
  return { publicKey: (await vapidKeys()).publicKey }
})
