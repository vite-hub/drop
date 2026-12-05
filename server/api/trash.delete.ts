import { defineHandler, HTTPError } from "vite-hub/server"
import { emptyTrash } from "../utils/drops"
import { requireIdentity } from "../utils/identity"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people can empty the Trash." })
  return { deleted: await emptyTrash(who, event) }
})
