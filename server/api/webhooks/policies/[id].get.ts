import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { readTeamPolicy } from "../../../utils/webhooks"

export default defineHandler(async (event) => readTeamPolicy(event, await requireIdentity(event), await routeId(event)))
