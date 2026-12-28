import { defineHandler, HTTPError } from "vite-hub/server"
import { BOARD_CONTENT_TYPE, serializeBoard } from "#shared/board"
import { findDropAt, permissions } from "../../../../utils/drops"
import { readBoard } from "../../../../utils/boards"
import { identify } from "../../../../utils/identity"
import { routeId } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const version = Number(event.url.searchParams.get("v")) || undefined
  const drop = await findDropAt(await routeId(event), version, event)
  const who = await identify(event)
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No such board." })
  const snapshot = await readBoard(drop)
  if (event.url.searchParams.has("raw"))
    return new Response(serializeBoard(snapshot), {
      headers: { "Content-Type": BOARD_CONTENT_TYPE, "Cache-Control": "private, no-store" },
    })
  return {
    snapshot,
    canEdit: !drop.head && !drop.expired && permissions(drop, who).edit,
    updatedAt: drop.updatedAt,
    decisionRevision: drop.decisionsRevisedAt ?? 0,
  }
})
