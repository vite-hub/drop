import { defineValidatedHandler } from "vite-hub/server"
import { WebhookCodeSchema } from "#shared/webhooks"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { verifyWebhookCode } from "../../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookCodeSchema },
  async handler(event) {
    const { code } = await event.req.json()
    return verifyWebhookCode(event, await requireIdentity(event), await routeId(event), code)
  },
})
