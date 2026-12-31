import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { boardOutline } from "#shared/board"
import { findDropByRef, permissions } from "../../utils/drops"
import { writeBoard } from "../../utils/boards"
import { requireIdentity } from "../../utils/identity"
import { logDrop } from "../../utils/logs"
import { noticeBoard } from "../../utils/presence"
import { BoardEdgeInput, BoardItemInput } from "../board"

export default defineMcpTool({
  name: "edit_board",
  title: "Edit a board",
  description:
    "Add, change or remove items and arrows on a shared board using ids from read_drop. Edit only what the user requested. Preserve other people's drawings.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  inputSchema: toStandardJsonSchema(
    toolInput({
      agent: v.optional(WriterAgentInput),
      id: v.pipe(v.string(), v.description("The board's drop id, or its link.")),
      add: v.optional(v.pipe(v.array(BoardItemInput), v.maxLength(500))),
      edges: v.optional(v.pipe(v.array(BoardEdgeInput), v.maxLength(500), v.description("Arrows to add."))),
      update: v.optional(
        v.pipe(
          v.array(v.partial(BoardItemInput, ["type", "in", "text", "x", "y", "w", "h", "color"])),
          v.maxLength(500),
          v.description("Items to change, by id; only the fields you pass change. type and in can't change."),
        ),
      ),
      remove: v.optional(
        v.pipe(
          v.array(v.string()),
          v.maxLength(500),
          v.description("Ids to delete, with the arrows attached to them; a frame takes what's inside with it."),
        ),
      ),
    }),
  ),
  handler: async ({ id, agent, ...edit }, event) => {
    const who = await requireIdentity(event)
    const drop = await findDropByRef(id, event)
    if (!drop || drop.kind !== "board" || !permissions(drop, who).edit)
      throw new HTTPError({ status: 404, message: `No board with id ${id} you can edit.` })
    if (drop.head || drop.expired)
      throw new HTTPError({ status: 409, message: "That's an older version of the board; edit the latest one." })
    const { board, changed, updatedAt } = await writeBoard(drop, { edit, who }, agentMetadata(agent))
    if (changed) await noticeBoard(event, drop, updatedAt)
    logDrop(event, drop, { change: "board" })
    return {
      content: [
        { type: "text" as const, text: `Changed ${changed} elements. The board now:\n\n${boardOutline(board)}` },
      ],
      structuredContent: { id: drop.id, changed },
    }
  },
})
