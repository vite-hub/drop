import { defineHandler } from "vite-hub/server"
import { findThread } from "../../../utils/comments"
import { findDrop, toSummary } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { acceptSuggestion } from "../../../utils/suggestions"

export default defineHandler(async (event) => {
  const thread = await findThread(await routeId(event))
  const drop = thread ? await findDrop(thread.meta.dropId) : null
  const { version, resolved } = await acceptSuggestion(drop, thread, await identify(event), event)
  return { ...toSummary(version), resolved }
})
