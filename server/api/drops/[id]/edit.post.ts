import { defineHandler, HTTPError } from "vite-hub/server"
import { splitFrontmatter } from "#shared/frontmatter"
import { findDrop, liveEditable, readText } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { ensureDraft } from "../../../utils/live-drafts"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const [drop, who] = await Promise.all([findDrop(id, event), identify(event)])
  if (!drop || !drop.blobKey || !liveEditable(drop, who))
    throw new HTTPError({ status: 404, statusText: "You can't edit this drop." })
  const key = drop.blobKey
  const documentId = await ensureDraft(drop, async () => splitFrontmatter(await readText(key)).body)
  logDrop(event, drop, { change: "draft" })
  return { documentId }
})
