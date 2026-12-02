import { defineHandler, HTTPError } from "h3"
import { answerable, taskAnswersOf } from "../../../utils/answers"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { handledTasks } from "../../../utils/queue-history"

export default defineHandler(async (event) => {
  const drop = await findDrop(await routeId(event), event)
  const who = await identify(event)
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const version = event.url.searchParams.get("version")
  if (version !== null && Number(version) !== drop.version)
    throw new HTTPError({ status: 409, statusText: "The queue changed. Reload to view its history." })
  const offset = Number(event.url.searchParams.get("offset") ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new HTTPError({ status: 400, statusText: "Invalid history offset." })
  return handledTasks(
    drop,
    () => (who && answerable(drop, who) ? taskAnswersOf(drop.id, who.userId) : Promise.resolve(new Map())),
    offset,
    event,
  )
})
