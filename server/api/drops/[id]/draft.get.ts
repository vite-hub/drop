import { defineHandler, HTTPError } from "h3"
import { readAgentDraft } from "../../../utils/agent-drafts"
import { draftHtml, findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const [drop, who] = await Promise.all([findDrop(await routeId(event), event), identify(event)])
  event.res.headers.set("Cache-Control", "private, no-store")
  const draft = drop && permissions(drop, who).view ? await readAgentDraft(drop) : null
  if (!drop || !draft) throw new HTTPError({ status: 404, statusText: "No draft of this drop is being written." })
  return { rev: draft.rev, base: draft.base, html: await draftHtml(drop, draft, event.url.origin, event) }
})
