import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { answerAgentMessage, requireAgentOwner } from "../../utils/agent-thread"
import { addReply, findCommentByNumber, findThread, openByPage, setResolved, wroteThread } from "../../utils/comments"
import { permissions } from "../../utils/drops"
import { feedbackThreadNumber } from "#shared/feedback"
import { linkedDropId } from "#shared/links"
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
    "Answer a question or explain a blocker in its thread. Pass a single comment link, comment number or question id from read_drop, or the id of a private message from your user. If you can't resolve it or aren't sure, omit resolve. For completed edits use resolves on publish or update_drop without replying.",
  annotations: { readOnlyHint: false, destructiveHint: true },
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
      message: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(64),
          v.description(
            "The messageId from a private-message or action event, or from read_drop's privateMessages. For comment events use the comment number.",
          ),
        ),
      ),
      body: v.pipe(v.string(), v.minLength(1), v.maxLength(4000), v.description("The reply, in plain words.")),
      resolve: v.optional(
        v.pipe(v.boolean(), v.description("Close the thread only if your answer settles it and you can resolve it.")),
      ),
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async ({ id, comment, question, message, body, resolve, agent }, event) => {
    const who = await requireIdentity(event)
    const declared = agentMetadata(agent)
    const start = await activityStart()
    const text = body.trim()
    if (!text) throw new HTTPError({ status: 400, message: "Write the reply." })
    const { drop, page } = await findDropOrSite(id, who, event)
    if (!drop || !permissions(drop, who).comment)
      throw new HTTPError({ status: 404, message: `No drop with id ${id} you can comment on.` })
    const link = page ? null : URL.parse(id, event.url.origin)
    const linked = feedbackThreadNumber(link)
    if (
      link?.searchParams.has("comment") &&
      (linkedDropId(link.href, event.url.origin) !== drop.id ||
        linked === undefined ||
        link.searchParams.getAll("comment").length !== 1 ||
        (comment !== undefined && comment !== linked) ||
        question !== undefined ||
        message !== undefined)
    )
      throw new HTTPError({
        status: 400,
        message: "The reply target conflicts with the comment link. Nothing was sent.",
      })
    const n = comment ?? linked
    if ([n, question, message].filter((target) => target !== undefined).length !== 1)
      throw new HTTPError({ status: 400, message: "Pass one of comment, question or message. Nothing was sent." })
    if (message !== undefined) {
      if (resolve)
        throw new HTTPError({ status: 400, message: "A private message can't be resolved. Nothing was sent." })
      const reply = await answerAgentMessage(requireAgentOwner(drop, who), who, message, text, declared)
      logDrop(event, drop, { change: "agent-reply" })
      return {
        content: [
          { type: "text" as const, text: "Replied privately. Only your user sees it, in the drop's Agent panel." },
        ],
        structuredContent: { message, reply },
      }
    }
    if (question !== undefined) {
      const decision = questionOf(drop, question)
      if (resolve) await checkResolveQuestion(drop, who, decision)
      const reply = await replyToQuestion(event, drop, who, question, text, declared)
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
          reply,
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
        thread.messages.every((known, index) => {
          const latest = current.messages[index]
          return latest?.id === known.id && latest.editedAt === known.editedAt && latest.body === known.body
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
  const list = open.map(
    (item) => `#${item.n}${site ? ` on ${item.page}` : ""}${item.answered ? " (an agent replied last)" : ""}`,
  )
  return `Still open: ${list.join(", ")}. Read the drop again for what each needs.`
}
