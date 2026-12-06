import { defineHandler, HTTPError } from "vite-hub/server"
import { findDropAt, permissions } from "../../../../utils/drops"
import { readBoard } from "../../../../utils/boards"
import { identify } from "../../../../utils/identity"
import { routeId } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const version = Number(event.url.searchParams.get("v")) || undefined
  const drop = await findDropAt(await routeId(event), version, event)
  const who = await identify(event)
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No such board." })
  return {
    snapshot: await readBoard(drop),
    canEdit: !drop.head && !drop.expired && permissions(drop, who).edit,
    updatedAt: drop.updatedAt,
    decisionRevision: drop.decisionsRevisedAt ?? 0,
  }
})
