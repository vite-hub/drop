import { defineValidatedHandler } from "vite-hub/server"
import { WebhookCreateSchema } from "#shared/webhooks"
import { requireIdentity } from "../../utils/identity"
import { createWebhook } from "../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookCreateSchema },
  async handler(event) {
    return createWebhook(event, await requireIdentity(event), await event.req.json())
  },
})
