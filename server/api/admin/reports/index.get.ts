import { desc, sql } from "drizzle-orm"
import { defineHandler } from "vite-hub/server"
import { db } from "vite-hub/database"
import { abuseReports } from "../../../databases/default/index"
import { requireAdmin } from "../../../utils/identity"
export default defineHandler(async (event) => {
  await requireAdmin(event)
  event.res.headers.set("Cache-Control", "private, no-store")
  return db
    .select()
    .from(abuseReports)
    .orderBy(sql`CASE WHEN ${abuseReports.status} = 'open' THEN 0 ELSE 1 END`, desc(abuseReports.createdAt))
    .limit(200)
})
