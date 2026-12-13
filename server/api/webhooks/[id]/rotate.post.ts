import { defineValidatedHandler } from "vite-hub/server"
import { WebhookRotateSchema } from "#shared/webhooks"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { rotateWebhook } from "../../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookRotateSchema },
  async handler(event) {
    const { confirm } = await event.req.json()
    return rotateWebhook(event, await requireIdentity(event), await routeId(event), confirm)
  },
})
