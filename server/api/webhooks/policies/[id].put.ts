import { defineValidatedHandler } from "vite-hub/server"
import { WebhookPolicySchema } from "#shared/webhooks"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { setTeamPolicy } from "../../../utils/webhooks"

export default defineValidatedHandler({
  validate: { body: WebhookPolicySchema },
  async handler(event) {
    return setTeamPolicy(event, await requireIdentity(event), await routeId(event), await event.req.json())
  },
})
