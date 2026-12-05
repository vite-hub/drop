import { defineHandler, HTTPError } from "vite-hub/server"
import { readAgentDraft } from "../../../utils/agent-drafts"
import { draftBody, findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import type { AgentDraftDetail } from "#shared/types"

export default defineHandler(async (event): Promise<AgentDraftDetail> => {
  const [drop, who] = await Promise.all([findDrop(await routeId(event), event), identify(event)])
  event.res.headers.set("Cache-Control", "private, no-store")
  const draft = drop && permissions(drop, who).view ? await readAgentDraft(drop) : null
  if (!drop || !draft) throw new HTTPError({ status: 404, statusText: "No draft of this drop is being written." })
  const { rev, base, updatedAt, author, agent } = draft
  const { thread, ...shown } = agent ?? {}
  return {
    rev,
    base,
    version: base + 1,
    updatedAt,
    author: { name: author.name, image: author.image },
    agent: agent && (who?.userId === author.id ? agent : shown),
    ...(await draftBody(drop, draft, event.url.origin, event)),
  }
})
