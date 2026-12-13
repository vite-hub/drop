import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { routeId } from "../../utils/params"
import { deleteWebhook } from "../../utils/webhooks"

export default defineHandler(async (event) => {
  await deleteWebhook(event, await requireIdentity(event), await routeId(event))
  return { ok: true }
})
