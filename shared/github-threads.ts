import type { CommentMessage, CommentSubject, CommentThread, CommentUser } from "vite-hub/comments/client"
import type { GitHubComment } from "./types"

type Message = Pick<GitHubComment, "id" | "body" | "authorId" | "authorName" | "authorImage" | "createdAt">

const GITHUB_PREFIX = "github:"
export const githubThreadOf = (id: string) => id.slice(GITHUB_PREFIX.length)

const person = (message: Message): CommentUser => ({
  id: message.authorId,
  name: message.authorName,
  ...(message.authorImage ? { image: message.authorImage } : {}),
})

const messageOf = (threadId: string, message: Message): CommentMessage => ({
  id: message.id,
  threadId,
  body: message.body,
  author: person(message),
  mentions: [],
  attachments: [],
  createdAt: message.createdAt,
})

export function githubThread(comment: GitHubComment, subject: CommentSubject): CommentThread {
  const messages = [comment, ...comment.replies].map((message) => messageOf(comment.id, message))
  return {
    id: comment.id,
    scope: `${subject.kind}:${subject.id}`,
    n: 0,
    subject,
    anchor: { kind: "page" },
    status: comment.resolved ? "resolved" : "open",
    author: person(comment),
    messages,
    createdAt: comment.createdAt,
    updatedAt: messages.at(-1)?.createdAt ?? comment.createdAt,
  }
}

export function githubPlace(comment: GitHubComment) {
  if (!comment.path) return "Pull request"
  const line =
    comment.startLine && comment.startLine !== comment.line ? `${comment.startLine}-${comment.line}` : comment.line
  return line ? `${comment.path}:${line}` : comment.path
}

export const canOnGitHub = (action: string, comment: GitHubComment, canComment: boolean) =>
  action === "reply" || (action === "resolve" && comment.kind !== "page") ? canComment : false
