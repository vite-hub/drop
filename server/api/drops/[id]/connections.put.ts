import { and, eq } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { defineHandler, HTTPError } from "vite-hub/server"
import { drops } from "../../../databases/default/index"
import { appConnections, connectionApproval } from "../../../utils/connections"
import { findDrop } from "../../../utils/drops"
import { requireAdmin } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

const Body = v.object({ version: v.number(), names: v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(16)) })

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop?.server) throw new HTTPError({ status: 404, statusText: "This app was deleted, or it has no server." })
  const body = v.safeParse(Body, await event.req.json().catch(() => null))
  if (!body.success) throw new HTTPError({ status: 400, statusText: "Pass the version and the names to approve." })
  if (body.output.version !== drop.version)
    throw new HTTPError({ status: 409, statusText: "A newer version is available. Open it before approving." })
  const approval = connectionApproval(drop, who, body.output.names, event)
  if (typeof approval === "string") throw new HTTPError({ status: 400, statusText: approval })
  const [saved] = await db
    .update(drops)
    .set({ connectionApproval: approval })
    .where(and(eq(drops.id, drop.id), eq(drops.version, drop.version)))
    .returning({ id: drops.id })
  if (!saved)
    throw new HTTPError({ status: 409, statusText: "A newer version is available. Open it before approving." })
  return appConnections({ ...drop, connectionApproval: approval }, who, event)
})
