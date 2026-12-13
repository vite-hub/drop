import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { testWebhook } from "../../../utils/webhooks"

export default defineHandler(async (event) => testWebhook(event, await requireIdentity(event), await routeId(event)))
