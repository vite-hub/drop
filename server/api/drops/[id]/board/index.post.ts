import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import * as v from "valibot"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { clientAddress } from "../../../../utils/client-address"
import { findDrop, permissions } from "../../../../utils/drops"
import { writeBoard } from "../../../../utils/boards"
import { identify } from "../../../../utils/identity"
import { logDrop } from "../../../../utils/logs"
import { noticeBoard } from "../../../../utils/presence"
import { routeId } from "../../../../utils/params"

const IndexRepair = v.object({
  id: v.pipe(v.string(), v.maxLength(100)),
  version: v.pipe(v.number(), v.integer()),
  versionNonce: v.pipe(v.number(), v.integer()),
  previousIndex: v.nullable(v.string()),
  index: v.pipe(v.string(), v.minLength(1)),
})
const BoardSave = v.object({
  agent: v.optional(WriterAgentInput),
  elements: v.pipe(v.array(v.record(v.string(), v.unknown())), v.maxLength(5000)),
  indexRepairs: v.optional(v.pipe(v.array(IndexRepair), v.maxLength(50_000))),
})

export default defineValidatedHandler({
  validate: { body: BoardSave },
  async handler(event) {
    const drop = await findDrop(await routeId(event), event)
    const who = await identify(event)
    if (!drop || drop.expired || !permissions(drop, who).edit)
      throw new HTTPError({ status: 404, statusText: "You can't draw on this board." })
    await requireRateLimit(event, "board", { key: who?.userId ?? clientAddress(event), limit: 120, window: "1m" })
    const { elements, indexRepairs, agent } = await event.req.json()
    const { updatedAt, changed } = await writeBoard(drop, { elements, indexRepairs, who }, agentMetadata(agent))
    if (changed) await noticeBoard(event, drop, updatedAt)
    logDrop(event, drop, { change: "board" })
    return { updatedAt }
  },
})
