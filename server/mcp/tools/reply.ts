import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { addReply, findCommentByNumber, findThread, openByPage, setResolved, wroteThread } from "../../utils/comments"
import { permissions } from "../../utils/drops"
import { isSitePattern } from "#shared/review"
import { findDropOrSite, mayResolveSite, originOf } from "../../utils/review"
import { requireIdentity } from "../../utils/identity"
import { logDrop } from "../../utils/logs"
import { activityStart } from "../../utils/activity"
import { ownWatch, watchLine } from "../../utils/watch"
import { noticeComments } from "../../utils/presence"
import { checkResolveQuestion, questionOf, replyToQuestion, resolveQuestion } from "../../utils/decisions"
import { QuizId } from "#shared/quiz"
import { agentMetadata, WriterAgentInput } from "#shared/agent"

export default defineMcpTool({
  name: "reply",
  title: "Reply to a comment or an answer",
  description:
    "Reply in a comment's thread, by its number from read_drop, when someone asks a question you can answer without an edit, when something important needs their attention, or when you're blocked. Pass resolve: true only if your answer settles the thread and you have permission to close it. If you can't resolve it or aren't sure, omit resolve and send the answer without closing the thread. For blockers (an unanswered question, a task you couldn't do or refused, or a choice for the owner), say what you need and leave the thread open. Never reply to say \"done\", \"applied\" or \"fixed\": when you did what a comment asks, resolve it (publish with resolves, or update_drop with resolves) and write nothing, because the version's changelog or the changed text is already the report. To answer what someone wrote under one of the drop's questions, pass question, its id from read_drop's Decisions, instead of comment: the reply shows in that question's thread on the drop's page. Pass agent with your harness and session.thread whenever you know them, so the reply shows who wrote it and links back to your session.",
  inputSchema: toStandardJsonSchema(
    v.object({
      id: v.pipe(
        v.string(),
        v.description(
          "Drop id, its link, or the address of a page under site review, such as a pull request's preview: that finds the site drop covering it.",
        ),
      ),
      comment: v.optional(
        v.pipe(v.number(), v.integer(), v.minValue(1), v.description("The comment's number, from read_drop.")),
      ),
      question: v.optional(
        v.pipe(
          QuizId,
          v.description("The id of a question the current version asks, from read_drop's Decisions, without the #."),
        ),
      ),
      body: v.pipe(v.string(), v.minLength(1), v.maxLength(4000), v.description("The reply, in plain words.")),
      resolve: v.optional(
        v.pipe(
          v.boolean(),
          v.description(
            "Resolve the comment, or the question's thread, after replying, only when the reply settles it and you have permission to resolve. If you lack permission or are unsure, omit this field and send the reply. To close a comment you fixed, don't reply: use resolves on publish or update_drop.",
          ),
        ),
      ),
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async ({ id, comment: n, question, body, resolve, agent }, event) => {
    const who = await requireIdentity(event)
    const declared = agentMetadata(agent)
    const start = await activityStart()
    const text = body.trim()
    if (!text) throw new HTTPError({ status: 400, message: "Write the reply." })
    const { drop, page } = await findDropOrSite(id, who, event)
    if (!drop || !permissions(drop, who).comment)
      throw new HTTPError({ status: 404, message: `No drop with id ${id} you can comment on.` })
    if ((n === undefined) === (question === undefined))
      throw new HTTPError({ status: 400, message: "Pass either comment or question. Nothing was sent." })
    if (question !== undefined) {
      const decision = questionOf(drop, question)
      if (resolve) await checkResolveQuestion(drop, who, decision)
      const message = await replyToQuestion(event, drop, who, question, text, declared)
      if (resolve) await resolveQuestion(event, drop, who, decision, true, declared)
      logDrop(event, drop, { change: resolve ? "reply-resolve" : "reply" })
      const watch = await ownWatch(event, drop, who, start, declared?.harness)
      return {
        content: [
          {
            type: "text" as const,
            text: `Replied under #${question}${resolve ? " and resolved its thread" : ""}. It shows in that question's thread on the drop's page.${watch ? `\n\n${watchLine(watch)}` : ""}`,
          },
        ],
        structuredContent: {
          question,
          reply: message,
          ...(resolve ? { resolved: true } : {}),
          ...(watch ? { watch } : {}),
        },
      }
    }
    if (n === undefined) throw new HTTPError({ status: 400, message: "Pass the comment's number." })
    const thread = await findCommentByNumber(drop, n)
    if (!thread) throw new HTTPError({ status: 404, message: `No comment #${n} on this drop.` })
    const mayResolve =
      drop.kind === "site" ? mayResolveSite(drop, who, wroteThread(thread, who.userId)) : permissions(drop, who).manage
    if (resolve && !mayResolve)
      throw new HTTPError({ status: 403, message: `Only the drop's owner resolves #${n}. Nothing was sent.` })
    const reply = await addReply(thread, who, text, declared)
    let resolved = false
    if (resolve) {
      const current = await findThread(thread.id)
      const onlyOurReply =
        current?.updatedAt === reply.createdAt &&
        current.messages.length === thread.messages.length + 1 &&
        current.messages.at(-1)?.id === reply.id &&
        thread.messages.every((message, index) => {
          const latest = current.messages[index]
          return latest?.id === message.id && latest.editedAt === message.editedAt && latest.body === message.body
        })
      if (onlyOurReply) resolved = Boolean(await setResolved(thread, true, who, declared, reply.createdAt))
      if (resolved) await noticeComments(event, drop, [thread])
    }
    logDrop(event, drop, { change: resolved ? "reply-resolve" : "reply" })
    const within = page && drop.kind === "site" && isSitePattern(drop.siteUrl!) ? originOf(page) : undefined
    const open = await openByPage(drop, within).then(
      (pages) => [...pages].flatMap(([where, list]) => list.map((item) => ({ ...item, page: where || "/" }))),
      () => null,
    )
    const replied = `Replied to #${n}${resolved ? " and resolved it" : ""}.${resolve && !resolved ? " The thread changed. Read it again before resolving. Do not send the answer twice." : ""}`
    const watch = await ownWatch(event, drop, who, start, declared?.harness)
    return {
      content: [
        {
          type: "text" as const,
          text: `${replied} ${open ? stillOpen(open, drop.kind === "site") : UNCOUNTED}${watch ? `\n\n${watchLine(watch)}` : ""}`,
        },
      ],
      structuredContent: {
        comment: n,
        reply,
        ...(resolve ? { resolved } : {}),
        stillOpen: open,
        ...(watch ? { watch } : {}),
      },
    }
  },
})

const UNCOUNTED = "What's still open couldn't be read just now: read the drop again before you say the review is done."

function stillOpen(open: { n: number; answered: boolean; page: string }[], site: boolean) {
  if (!open.length) return "No open comments."
  const numbers = (list: typeof open) => list.map((item) => `#${item.n}${site ? ` on ${item.page}` : ""}`).join(", ")
  const noAgentReplyLast = open.filter((item) => !item.answered)
  const agentReplied = open.filter((item) => item.answered)
  return [
    ...(noAgentReplyLast.length ? [`Still open without an agent reply last: ${numbers(noAgentReplyLast)}.`] : []),
    ...(agentReplied.length ? [`Open with an agent reply last: ${numbers(agentReplied)}.`] : []),
    "Resolve completed edits without replying. Answer questions that need words rather than edits, or say what you need if blocked and leave the thread open. Check the replies to see what still needs work.",
  ].join(" ")
}
