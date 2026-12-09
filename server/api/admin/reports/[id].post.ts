import { eq } from "drizzle-orm"
import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { ReportActionSchema } from "#shared/schemas"
import { abuseReports, drops } from "../../../databases/default/index"
import { findDrop } from "../../../utils/drops"
import { authFor, requireAdmin } from "../../../utils/identity"
import { logAudit } from "../../../utils/logs"
import { routeId } from "../../../utils/params"
export default defineValidatedHandler({
  validate: { body: ReportActionSchema },
  async handler(event) {
    const who = await requireAdmin(event)
    const id = await routeId(event)
    const [report] = await db.select().from(abuseReports).where(eq(abuseReports.id, id)).limit(1)
    if (!report) throw new HTTPError({ status: 404, statusText: "No report with that id." })
    const { action } = await event.req.json()
    if (action === "ban") {
      if (!report.publisherId || report.publisherId === who.userId)
        throw new HTTPError({ status: 400, statusText: "This publisher cannot be banned." })
      await authFor(event).api.banUser({
        headers: event.req.headers,
        body: { userId: report.publisherId, banReason: "Abuse report" },
      })
      await db.update(drops).set({ quarantinedAt: Date.now() }).where(eq(drops.ownerId, report.publisherId))
    }
    if (action === "quarantine" && report.dropId) {
      const drop = await findDrop(report.dropId, event)
      if (drop) await db.update(drops).set({ quarantinedAt: Date.now() }).where(eq(drops.id, drop.id))
    }
    const audit = () =>
      logAudit(event, who, `report.${action}`, {
        type: "report",
        id,
        drop: report.dropId,
        owner: report.ownerId,
        publisher: report.publisherId,
      })
    if (report.status === "quarantined" || report.status === "banned") {
      if (action === "dismiss") {
        audit()
        return { ok: true }
      }
    }
    await db
      .update(abuseReports)
      .set({
        status: action === "dismiss" ? "dismissed" : action === "ban" ? "banned" : "quarantined",
        resolvedAt: Date.now(),
        resolvedBy: who.userId,
      })
      .where(eq(abuseReports.id, id))
    audit()
    return { ok: true }
  },
})
