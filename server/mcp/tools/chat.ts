import { registerWriter } from "../../utils/agent-mentions"
import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { HTTPError } from "vite-hub/server"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { QuizId } from "#shared/quiz"
import { CommentSchema, QuickRepliesSchema } from "#shared/schemas"
import { chatLine, chatOf } from "../../utils/chat"
import { addReply, findCommentByNumber } from "../../utils/comments"
import { replyToQuestion } from "../../utils/decisions"
import { permissions } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { logDrop } from "../../utils/logs"
import { postComment } from "../../utils/post-comment"
import { findDropOrSite } from "../../utils/review"
import { mentionFields } from "../mentions"

export default defineMcpTool({
  name: "chat",
  title: "Read or write the drop's chat",
  description:
    "Read the conversation since a cursor, or post a message. Use list_mention_targets to notify someone about an open question.",
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: toStandardJsonSchema(
    toolInput({
      id: v.pipe(
        v.string(),
        v.description("Drop id, its link, or the address of a page under site review: that finds the site drop."),
      ),
      since: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(0),
          v.description("The cursor from your last chat call. Only entries after it come back."),
        ),
      ),
      message: v.optional(
        v.pipe(v.string(), v.minLength(1), v.maxLength(4000), v.description("What to say, in Markdown.")),
      ),
      comment: v.optional(
        v.pipe(v.number(), v.integer(), v.minValue(1), v.description("Post the message as a reply to this comment.")),
      ),
      question: v.optional(
        v.pipe(QuizId, v.description("Post the message under this question of the current version, without the #.")),
      ),
      quickReplies: v.optional(
        v.pipe(
          QuickRepliesSchema,
          v.description(
            'One to four emoji the reader can send with one tap, such as ["👍", "👎"] for a yes or no question. Only with a new message.',
          ),
        ),
      ),
      ...mentionFields,
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async (
    { id, since, message, comment, question, quickReplies, mentions, requestId, agentKey, agent },
    event,
  ) => {
    const who = await requireIdentity(event)
    const declared = agentMetadata(agent)
    const { drop } = await findDropOrSite(id, who, event, message ? undefined : since)
    if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    const text = message?.trim()
    if (message !== undefined && !text) throw new HTTPError({ status: 400, message: "Write the message." })
    if ((comment !== undefined || question !== undefined || quickReplies || mentions.length || requestId) && !text)
      throw new HTTPError({ status: 400, message: "Pass message to reply. Nothing was sent." })
    if (comment !== undefined && question !== undefined)
      throw new HTTPError({ status: 400, message: "Pass comment or question, not both. Nothing was sent." })
    if (quickReplies && (comment !== undefined || question !== undefined))
      throw new HTTPError({
        status: 400,
        message: "Quick replies go on a new message, without comment or question. Nothing was sent.",
      })
    let posted: { text: string; messageId: string } | undefined
    if (text) {
      if (!permissions(drop, who).comment)
        throw new HTTPError({ status: 403, message: "You can read this chat but not write in it. Nothing was sent." })
      posted = await post()
      logDrop(event, drop, { change: "chat" })
    }
    const chat = await chatOf(drop, who, since)
    const lines = chat.entries.length ? chat.entries.map(chatLine).join("\n\n") : "Nothing new."
    return {
      content: [
        {
          type: "text" as const,
          text: `${posted ? `${posted.text}\n\n` : ""}${lines}${chat.more ? "\n\nOlder entries were left out. Read comments with read_drop." : ""}\n\nNext cursor: ${chat.cursor}`,
        },
      ],
      structuredContent: {
        id: drop.id,
        ...(posted ? { messageId: posted.messageId } : {}),
        entries: chat.entries,
        cursor: chat.cursor,
        ...(chat.more ? { more: true } : {}),
      },
    }

    async function post() {
      const writer = await registerWriter(who, drop!.id, agentKey, declared?.harness)
      if (question !== undefined) {
        const reply = await replyToQuestion(event, drop!, writer, question, text!, declared, { mentions, requestId })
        return { text: `Posted under question #${question}.`, messageId: reply.id }
      }
      if (comment !== undefined) {
        const thread = await findCommentByNumber(drop!, comment)
        if (!thread) throw new HTTPError({ status: 404, message: `No comment #${comment} on this drop.` })
        const reply = await addReply(thread, writer, text!, declared, { mentions, requestId })
        return { text: `Replied to comment ${comment}.`, messageId: reply.id }
      }
      const input = v.parse(CommentSchema, {
        kind: "page",
        selector: "",
        ox: 0,
        oy: 0,
        body: text,
        quickReplies,
        agent,
        mentions,
        requestId,
      })
      const saved = await postComment(event, drop!, writer, input)
      return { text: `Posted message ${saved.n}.`, messageId: saved.messageId }
    }
  },
})
