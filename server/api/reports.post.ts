import { useLogger } from "evlog/nitro/v3"
import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import { ReportSchema } from "#shared/schemas"
import { reportTarget } from "#shared/trust"
import { clientAddress } from "../utils/client-address"
import { abuseReports } from "../databases/default/index"
import { findDropByRef, findDropByBlob, permissions } from "../utils/drops"
import { identify } from "../utils/identity"
import { logAudit } from "../utils/logs"

export default defineValidatedHandler({
  validate: { body: ReportSchema },
  async handler(event) {
    await requireRateLimit(event, "abuse-report", { key: clientAddress(event), limit: 5, window: "1m" })
    const body = await event.req.json()
    const target = reportTarget(body.target)
    if (!target) throw new HTTPError({ status: 400, statusText: "Use a Drop share or file link." })
    const drop = target.startsWith("/d/")
      ? await findDropByRef(target, event)
      : await findDropByBlob(decodeURIComponent(target.slice(3)), event)
    if (drop && drop.share === "private")
      throw new HTTPError({ status: 404, statusText: "No public drop with that link." })
    const pinned = !drop && target.match(/^(\/d\/[^?]+)\?v=(\d+)$/)
    const head = pinned ? await findDropByRef(pinned[1]!, event) : null
    const replacedApp =
      pinned &&
      head?.kind === "app" &&
      Number(pinned[2]) < head.version &&
      head.share !== "private" &&
      permissions(head, await identify(event)).view
        ? head
        : null
    if (!drop && !replacedApp) {
      if (!target.startsWith("/f/")) throw new HTTPError({ status: 404, statusText: "No public drop with that link." })
      const key = decodeURIComponent(target.slice(3))
      if (key.startsWith("apps/")) throw new HTTPError({ status: 404, statusText: "No public file with that link." })
      const [error, file] = await blob.head(key)
      if (error?.code === "BLOB_NOT_FOUND")
        throw new HTTPError({ status: 404, statusText: "No public file with that link." })
      if (error) {
        useLogger(event).error(error, { action: "storage" })
        throw new HTTPError({ status: 503, statusText: "File storage is temporarily unavailable." })
      }
      if (!file) throw new HTTPError({ status: 404, statusText: "No public file with that link." })
    }
    const id = crypto.randomUUID()
    const dropId = drop?.id ?? replacedApp?.id
    await db.insert(abuseReports).values({
      id,
      target,
      dropId,
      ownerId: drop?.ownerId ?? replacedApp?.ownerId,
      publisherId: drop?.publisherId ?? (!drop?.head ? drop?.sessionPublisherId : undefined),
      reason: body.reason,
      details: body.details,
      email: body.email || null,
      createdAt: Date.now(),
    })
    logAudit(event, null, "report.create", { type: "report", id, target, reason: body.reason, drop: dropId })
    return { ok: true }
  },
})
