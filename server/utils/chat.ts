import { and, asc, eq, gte, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { formatElementReference } from "#shared/element-reference"
import { questionContent } from "#shared/poll-results"
import type { CommentAgent, DropComment, DropDecision, DropPick } from "#shared/types"
import { dropVersions } from "../databases/default/index"
import { messageAuthor } from "../mcp/format"
import { chatComments, listComments } from "./comments"
import { decisionsOf } from "./decisions"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"

type Role = "agent" | "owner" | "other"

interface Said {
  at: number
  author: string | null
  authorRole: Role
  agent?: CommentAgent
}

export type ChatEntry =
  | (Said & {
      kind: "message"
      messageId: string
      version: number
      mentions?: string[]
      body: string
      comment?: number
      on?: string
      resolved?: true
      replyTo?: { comment: number; message?: string } | { question: string; message?: string }
    })
  | { kind: "question"; version: number; at: number; question: string; body: string; options: string[]; open: boolean }
  | (Said & { kind: "answer"; version: number; body: string; question: string; choices: string[]; text?: string })

const CHAT_LIMIT = 200

export async function chatOf(drop: DropRow, who: Identity, since = 0) {
  const current = drop.head ?? drop
  const [loaded, asked, older] = await Promise.all([
    chatComments(drop, who.userId, drop.probeComments ? since : 0),
    decisionsOf(current, who, true, since),
    db
      .select({ version: dropVersions.version, createdAt: dropVersions.createdAt, decisions: dropVersions.decisions })
      .from(dropVersions)
      .where(and(eq(dropVersions.dropId, drop.id), questionHistory(drop.id, since)))
      .orderBy(asc(dropVersions.version)),
  ])
  const decisions: ChatEntry[] = [
    ...questionsOf(current, older, asked?.decisions ?? []),
    ...(asked?.decisions ?? []).flatMap((decision) => [
      ...answersOf(decision.id, decision.decide ? [decision.pick] : (decision.votes ?? [decision.pick]), who, current),
      ...decision.thread.map((message): ChatEntry => ({
        kind: "message",
        messageId: message.id,
        mentions: message.mentions,
        version: message.version,
        at: message.at,
        author: message.by,
        authorRole: message.agent ? "agent" : message.mine && who.userId === current.ownerId ? "owner" : "other",
        ...(message.agent ? { agent: message.agent } : {}),
        body: message.body,
        replyTo: { question: decision.id, ...(message.replyTo ? { message: message.replyTo } : {}) },
      })),
    ]),
    ...(asked?.previousDecisionAnswers ?? []).flatMap((pick) => answersOf(pick.id, [pick], who, current)),
  ]
  if (!loaded && !decisions.some((entry) => entry.at > since)) return { entries: [], cursor: since, more: false }
  const comments = loaded ?? (await listComments(drop, who.userId, "all"))
  const entries = [...comments.flatMap((comment) => fromComment(comment, current.ownerId)), ...decisions]
  const after = entries.filter((entry) => entry.at > since).sort((a, b) => a.at - b.at)
  const cursor = Math.max(since, ...entries.map((entry) => entry.at))
  return { entries: after.slice(-CHAT_LIMIT), cursor, more: after.length > CHAT_LIMIT }
}

function fromComment(comment: DropComment, ownerId: string): ChatEntry[] {
  const said = (message: Parameters<typeof messageAuthor>[0]) => {
    const { author, authorRole, agent } = messageAuthor(message, ownerId)
    return { author, authorRole, ...(agent ? { agent } : {}) }
  }
  return [
    {
      kind: "message",
      messageId: comment.messageId,
      version: comment.version,
      mentions: comment.mentions,
      at: comment.createdAt,
      ...said(comment),
      body: comment.body,
      comment: comment.n,
      ...(comment.kind === "page" && !comment.quote ? {} : { on: formatElementReference(comment) }),
      ...(comment.resolved ? { resolved: true as const } : {}),
    },
    ...comment.replies.map((reply): ChatEntry => ({
      kind: "message",
      messageId: reply.id,
      version: comment.version,
      mentions: reply.mentions,
      at: reply.createdAt,
      ...said(reply),
      body: reply.body,
      replyTo: { comment: comment.n, ...(reply.replyTo ? { message: reply.replyTo } : {}) },
    })),
  ]
}

function questionHistory(dropId: string, since: number) {
  const beforeFirstQuestion = sql`(
    SELECT coalesce(max(version), 0) FROM drop_versions
    WHERE drop_id = ${dropId} AND version < coalesce(
      (SELECT min(version) FROM drop_versions WHERE drop_id = ${dropId} AND created_at > ${since} AND decisions IS NOT NULL),
      (SELECT max(version) + 1 FROM drop_versions WHERE drop_id = ${dropId})
    )
  )`
  return gte(dropVersions.version, beforeFirstQuestion)
}

type Asked = DropDecision & { resolved?: unknown }

function questionsOf(
  current: Pick<DropRow, "version" | "createdAt">,
  older: { version: number; createdAt: number; decisions: Asked[] | null }[],
  open: Asked[],
): ChatEntry[] {
  const versions = [...older, { version: current.version, createdAt: current.createdAt, decisions: open }]
  type Poll = Extract<ChatEntry, { kind: "question" }>
  const polls: Poll[] = []
  let previous = new Map<string, { content: string; poll: Poll }>()
  for (const version of versions) {
    const active = new Map<string, { content: string; poll: Poll }>()
    for (const asked of version.decisions ?? []) {
      const content = (asked.decide ? "d" : "p") + questionContent(asked)
      const seen = previous.get(asked.id)
      const poll: Poll =
        seen?.content === content
          ? seen.poll
          : {
              kind: "question",
              version: version.version,
              at: version.createdAt,
              question: asked.id,
              body: asked.question,
              options: asked.options.map((option) => option.title),
              open: false,
            }
      if (poll !== seen?.poll) polls.push(poll)
      poll.open = version.version === current.version && !asked.resolved
      active.set(asked.id, { content, poll })
    }
    previous = active
  }
  return polls
}

function answersOf(
  question: string,
  picks: (DropPick | null)[],
  who: Identity,
  current: Pick<DropRow, "ownerId">,
): ChatEntry[] {
  return picks.flatMap((pick) =>
    pick
      ? [
          {
            kind: "answer" as const,
            at: pick.at,
            version: pick.version,
            body: pick.question,
            author: pick.by,
            authorRole: pick.mine && who.userId === current.ownerId ? ("owner" as const) : ("other" as const),
            question,
            choices: pick.choices.map((choice) => choice.title),
            ...(pick.text ? { text: pick.text } : {}),
          },
        ]
      : [],
  )
}

const quoted = (text: string) => text.replaceAll("\n", "\n  ")

export function chatLine(entry: ChatEntry) {
  const when = new Date(entry.at).toISOString()
  if (entry.kind === "question")
    return `${when} question #${entry.question} v${entry.version}${entry.open ? "" : " (closed)"}: ${quoted(entry.body)}\n  Options: ${entry.options.join(" | ")}`
  const who = `[${entry.authorRole}] ${entry.author ?? "Someone"}`
  if (entry.kind === "answer")
    return `${when} ${who} answered #${entry.question} v${entry.version} (${quoted(entry.body)}): ${entry.choices.join(", ") || "(no choice)"}${entry.text ? `\n  ${quoted(entry.text)}` : ""}`
  const where = entry.replyTo
    ? ("comment" in entry.replyTo
        ? ` in reply to comment ${entry.replyTo.comment}`
        : ` in reply to question #${entry.replyTo.question}`) +
      (entry.replyTo.message ? `, message ${entry.replyTo.message}` : "")
    : ` comment ${entry.comment}${entry.resolved ? " (resolved)" : ""}${entry.on ? ` on ${entry.on.replaceAll("\n", " ")}` : ""}`
  return `${when} ${who}${where}:\n  ${quoted(entry.body || "(no words)")}`
}
