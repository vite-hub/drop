import { defineValidatedHandler } from "vite-hub/server"
import { WebhookEstimateSchema } from "#shared/webhooks"
import { requireIdentity } from "../../utils/identity"
import { estimateWebhook } from "../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookEstimateSchema },
  async handler(event) {
    return estimateWebhook(event, await requireIdentity(event), await event.req.json())
  },
})
