import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { startWebhook } from "../../../utils/webhooks"

export default defineHandler(async (event) =>
  startWebhook(event, await requireIdentity(event), await routeId(event), "paused"),
)
