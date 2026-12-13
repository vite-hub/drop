import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../../../utils/identity"
import { routeId } from "../../../../utils/params"
import { listDeliveries } from "../../../../utils/webhook-deliveries"

export default defineHandler(async (event) => listDeliveries(event, await requireIdentity(event), await routeId(event)))
