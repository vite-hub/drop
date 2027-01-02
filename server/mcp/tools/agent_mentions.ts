import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { HTTPError } from "vite-hub/server"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { AgentKey } from "../mentions"
import { acknowledgeDelivery, pendingMentions, publicDelivery, takeDelivery } from "../../utils/agent-deliveries"
import { openSession } from "../../utils/agent-listeners"
import { connectSession, registerWriter } from "../../utils/agent-mentions"
import { notifyInbox } from "../../utils/inbox-notices"
import { requireIdentity } from "../../utils/identity"
import { findDropByRef, permissions, privateNote } from "../../utils/drops"

export default defineMcpTool({
  name: "agent_mentions",
  title: "Recover this session's replies",
  description:
    "Use connect with id after a browser publish to receive feedback. List with id registers for mentions only. Claim a delivery before work. Ack with the returned receipt after verification.",
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: toStandardJsonSchema(
    toolInput({
      key: AgentKey,
      id: v.optional(v.string()),
      agent: v.optional(WriterAgentInput),
      action: v.optional(v.picklist(["list", "connect", "claim", "ack"]), "list"),
      delivery: v.optional(v.string()),
      receipt: v.optional(v.string()),
    }),
  ),
  handler: async ({ key, id, agent, action, delivery, receipt }, event) => {
    const who = await requireIdentity(event)
    const hash = await openSession(who, key)
    let dropId
    if (action === "connect" && !id) throw new HTTPError({ status: 400, message: "Choose a drop to connect." })
    if (id) {
      const drop = await findDropByRef(id, event)
      if (!drop || drop.trashedAt || privateNote(drop) || !permissions(drop, who).comment)
        throw new HTTPError({ status: 404, message: "No drop you can comment on." })
      dropId = drop.id
      if (action === "list") await registerWriter(who, drop.id, key, agentMetadata(agent)?.harness)
      if (action === "connect" && (await connectSession(who, drop, hash, agentMetadata(agent)?.harness)))
        await notifyInbox([who.userId], event)
    }
    const { agents, pending } = await pendingMentions(event, who, dropId, hash)
    const item = pending.find((one) => one.id === delivery)
    const result =
      action === "list" || action === "connect"
        ? { agents, pending: pending.map(publicDelivery) }
        : action === "claim"
          ? await takeDelivery(item)
          : await acknowledgeDelivery(agents, delivery, receipt)
    if (action === "claim" || action === "ack") await notifyInbox([who.userId], event)
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent: result }
  },
})
