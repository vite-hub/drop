import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { INBOX_MAX_SUBJECT } from "#shared/inbox"
import { sendInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"
import { PublicLink, Words } from "../inbox"

export default defineMcpTool({
  name: "notify_user",
  title: "Send a message to someone's Inbox",
  description:
    "Send an in-app message on the user's behalf. Use only when requested, with an email address the user supplied. Drop identifies the recipient by email and shows both the sender and agent. Attach a Drop with dropId. A review without to goes to the user's own Inbox, only if they asked for a completion notice. Never send unsolicited progress updates. Read replies with inbox_conversation.",
  inputSchema: toStandardJsonSchema(
    v.object({
      to: v.optional(
        v.pipe(
          v.string(),
          v.email(),
          v.description("Email of the person's Drop account. Leave it out only for kind review to yourself."),
        ),
      ),
      subject: v.optional(v.pipe(v.string(), v.maxLength(INBOX_MAX_SUBJECT), v.description("A short subject line."))),
      body: v.pipe(Words, v.description("The message, in plain words.")),
      dropId: v.optional(v.pipe(v.string(), v.minLength(1), v.description("A drop this is about, by id."))),
      link: v.optional(v.pipe(PublicLink, v.description("A public http or https link to attach."))),
      kind: v.optional(
        v.pipe(v.picklist(["message", "share", "review"]), v.description("Default message.")),
        "message",
      ),
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async ({ to, subject, body, dropId, link, kind, agent }, event) => {
    const who = await requireIdentity(event)
    if (!to && kind !== "review")
      throw new HTTPError({
        status: 400,
        message: "Say who it is for: pass to, an email the user gave you. Nothing was sent.",
      })
    const sent = await sendInbox(
      event,
      who,
      {
        ...(to ? { to } : {}),
        ...(subject ? { subject } : {}),
        body,
        ...(dropId ? { dropId } : {}),
        ...(link ? { link } : {}),
        kind,
      },
      agentMetadata(agent),
    )
    return {
      content: [
        {
          type: "text" as const,
          text: `Sent ${to ? `to ${to}` : "to the user's own Inbox"}${sent.conversationId ? `. Conversation ${sent.conversationId}: read replies with inbox_conversation` : ""}.`,
        },
      ],
      structuredContent: { id: sent.id, ...(sent.conversationId ? { conversationId: sent.conversationId } : {}) },
    }
  },
})
