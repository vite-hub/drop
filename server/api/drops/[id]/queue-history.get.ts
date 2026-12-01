import { defineHandler, HTTPError } from "h3"
import type { HandledTask } from "#shared/queue"
import { answerable, answersOf } from "../../../utils/answers"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { handledTasks } from "../../../utils/queue-history"

export default defineHandler(async (event): Promise<{ tasks: HandledTask[] }> => {
  const drop = await findDrop(await routeId(event), event)
  const who = await identify(event)
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const mine = who && answerable(drop, who) ? await answersOf(drop.id, who.userId) : []
  const answers = new Map(mine.filter((answer) => answer.kind === "task").map((answer) => [answer.id, answer.latest]))
  return { tasks: await handledTasks(drop, answers, event) }
})
