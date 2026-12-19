import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { HTTPError } from "vite-hub/server"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { QuizId } from "#shared/quiz"
import { CommentSchema } from "#shared/schemas"
import { activityStart } from "../../utils/activity"
import { chatLine, chatOf } from "../../utils/chat"
import { addReply, findCommentByNumber } from "../../utils/comments"
import { replyToQuestion } from "../../utils/decisions"
import { permissions } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { logDrop } from "../../utils/logs"
import { postComment } from "../../utils/post-comment"
import { findDropOrSite } from "../../utils/review"
import { ownWatch, watchLine } from "../../utils/watch"

export default defineMcpTool({
  name: "chat",
  title: "Read or write the drop's chat",
  description:
    "The drop's conversation in order: messages, comments, replies, your questions and their answers. Without message it only reads; pass since from the last cursor. A comment needs no answer: write only to answer a question or say what you changed.",
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: toStandardJsonSchema(
    v.object({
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
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async ({ id, since, message, comment, question, agent }, event) => {
    const who = await requireIdentity(event)
    const declared = agentMetadata(agent)
    const start = await activityStart()
    const { drop } = await findDropOrSite(id, who, event)
    if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    const text = message?.trim()
    if (message !== undefined && !text) throw new HTTPError({ status: 400, message: "Write the message." })
    if ((comment !== undefined || question !== undefined) && !text)
      throw new HTTPError({ status: 400, message: "Pass message to reply. Nothing was sent." })
    if (comment !== undefined && question !== undefined)
      throw new HTTPError({ status: 400, message: "Pass comment or question, not both. Nothing was sent." })
    let posted: string | undefined
    if (text) {
      if (!permissions(drop, who).comment)
        throw new HTTPError({ status: 403, message: "You can read this chat but not write in it. Nothing was sent." })
      posted = await post()
      logDrop(event, drop, { change: "chat" })
    }
    const chat = await chatOf(drop, who, since)
    const watch = text ? await ownWatch(event, drop, who, start, declared?.harness) : undefined
    const lines = chat.entries.length ? chat.entries.map(chatLine).join("\n\n") : "Nothing new."
    return {
      content: [
        {
          type: "text" as const,
          text: `${posted ? `${posted}\n\n` : ""}${lines}${chat.more ? "\n\nOlder entries were left out. Read comments with read_drop." : ""}\n\nNext cursor: ${chat.cursor}${watch ? `\n\n${watchLine(watch)}` : ""}`,
        },
      ],
      structuredContent: {
        id: drop.id,
        entries: chat.entries,
        cursor: chat.cursor,
        ...(chat.more ? { more: true } : {}),
        ...(watch ? { watch } : {}),
      },
    }

    async function post() {
      if (question !== undefined) {
        await replyToQuestion(event, drop!, who, question, text!, declared)
        return `Posted under question #${question}.`
      }
      if (comment !== undefined) {
        const thread = await findCommentByNumber(drop!, comment)
        if (!thread) throw new HTTPError({ status: 404, message: `No comment #${comment} on this drop.` })
        await addReply(thread, who, text!, declared)
        return `Replied to comment ${comment}.`
      }
      const input = v.parse(CommentSchema, { kind: "page", selector: "", ox: 0, oy: 0, body: text, agent })
      const saved = await postComment(event, drop!, who, input)
      return `Posted message ${saved.n}.`
    }
  },
})
