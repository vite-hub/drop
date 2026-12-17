import { eq } from "drizzle-orm"
import { db } from "vite-hub/database"
import { defineHandler, HTTPError } from "vite-hub/server"
import { drops } from "../../../databases/default/index"
import { appConnections } from "../../../utils/connections"
import { findDrop } from "../../../utils/drops"
import { requireAdmin } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop?.server) throw new HTTPError({ status: 404, statusText: "This app was deleted, or it has no server." })
  await db.update(drops).set({ connectionApproval: null }).where(eq(drops.id, drop.id))
  return appConnections({ ...drop, connectionApproval: null }, who, event)
})
