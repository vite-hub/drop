import { defineHandler, getValidatedRouterParams } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity } from "../../../../../utils/identity"
import { replayDelivery } from "../../../../../utils/webhook-deliveries"

const Id = v.pipe(v.string(), v.minLength(1), v.maxLength(64))
const Params = v.object({ id: Id, delivery: Id })

export default defineHandler(async (event) => {
  const { id, delivery } = await getValidatedRouterParams(event, Params)
  return replayDelivery(event, await requireIdentity(event), id, delivery)
})
