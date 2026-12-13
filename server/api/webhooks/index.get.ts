import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { listWebhooks } from "../../utils/webhooks"

export default defineHandler(async (event) => listWebhooks(event, await requireIdentity(event)))
