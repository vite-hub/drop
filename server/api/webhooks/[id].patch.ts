import { defineValidatedHandler } from "vite-hub/server"
import { WebhookEditSchema } from "#shared/webhooks"
import { requireIdentity } from "../../utils/identity"
import { routeId } from "../../utils/params"
import { editWebhook } from "../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookEditSchema },
  async handler(event) {
    return editWebhook(event, await requireIdentity(event), await routeId(event), await event.req.json())
  },
})
