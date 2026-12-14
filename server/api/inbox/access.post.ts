import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import { AccessInput, dropAccess } from "../../utils/drop-access"
import { requireIdentity } from "../../utils/identity"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 2048)
  event.res.headers.set("Cache-Control", "no-store")
  return dropAccess(event, who, await readValidatedBody(event, AccessInput))
})
