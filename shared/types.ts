import type { Ticket } from "@vite-hub/forge/tickets"
import type { FieldValues } from "./comment-fields"
import type { CommentDelivery } from "vite-hub/comments/client"
import type { AgentMetadata } from "./agent"
import type { Lifetime } from "./expiry"
import type { PageAction } from "./page-actions"
import type { Role } from "./roles"
import type { Ink } from "vite-hub/comments/anchor"
import type { MoveChange } from "movemode/change"
import type { ReviewBuild } from "./schemas"
import type { DropMode, Share } from "./share"

export const DROP_KINDS = ["markdown", "html", "image", "file", "app", "folder", "site", "board", "link"] as const
export type DropKind = (typeof DROP_KINDS)[number]
export const DROP_ROLES = ["notes-folder", "notes", "agent-image"] as const
type DropRole = (typeof DROP_ROLES)[number]
export const ACTOR_KINDS = ["agent", "browser"] as const
export type ActorKind = (typeof ACTOR_KINDS)[number]
export const VIEWER_KINDS = ["person", "anonymous", "agent"] as const
export type ViewerKind = (typeof VIEWER_KINDS)[number]

export const TREE_ROWS = 30

export interface DropTree {
  drops: DropSummary[]
  total: number
}

export interface DropSummary {
  id: string
  link: string
  slug: string
  kind: DropKind
  title: string
  filename: string
  size: number
  version: number
  shareReview: "pending" | "rejected" | null
  quarantinedAt: number | null
  share: Share
  actorKind: ActorKind
  actorName: string
  harness?: string
  createdAt: number
  updatedAt: number
  placedAt: number
  paths?: string[]
  fileCount?: number
  server?: AppServer
  expiresAt: number | null
  lifetime: Lifetime
  keepReason: string | null
  note: string | null
  trashedAt: number | null
  trashReason: "deleted" | "expired" | null
  parentId: string | null
  sharedFrom?: { id: string; title: string }
  ownShare?: Share
  teamFolder?: boolean
  team?: string
  items?: number
  href?: string
  thumbnail?: string
  path?: DropCrumb[]
  snippet?: string
  owner?: { name: string; image: string | null }
  pinned?: boolean
  role?: DropRole
  domain?: string
  label?: DropLabel | null
  where?: { id: string; title: string }
  unseen?: DropUnseen
}

export interface DropPeek {
  id: string
  kind: DropKind
  title: string
  thumbnail?: string
  text?: string
  inside?: DropPeek[]
}

export type DropPeeks = Record<string, DropPeek>

export type DropGalleryItem = DropCrumb & { thumbnail: string }

export interface DropCrumb {
  id: string
  kind: DropKind
  title: string
  link: string
  slug: string
  siteUrl?: string
}

export const actionLabels = {
  "start-draft": "started a draft",
  draft: "updated the draft",
  "delete-thread": "deleted a thread",
  "delete-reply": "deleted a reply",
  update: "updated the drop",
  board: "edited the board",
  edit: "edited a comment",
  reopen: "reopened a thread",
  trash: "moved the drop to Trash",
  restore: "restored the drop",
  resources: "updated the links",
}

export interface DropAction {
  id: number
  version: number
  kind: keyof typeof actionLabels
  authorName: string
  agent: CommentAgent | null
  at: number
}

export interface DropVersion {
  title: string
  version: number
  createdAt: number
  note: string | null
  actorName: string
  agent: AgentMetadata | null
  publisher?: string
  current?: boolean
}

export interface DropResource {
  url: string
  title?: string
}

export interface RelatedDrop {
  id: string
  title: string
  kind: DropKind
  links: DropResource[]
}

export interface DropAttachment {
  id: string
  kind: DropKind
  title: string
  filename: string
  size: number
  url: string
}

export interface DropRuntimeError {
  kind: "error" | "rejection" | "console" | "load"
  message: string
  source?: string
  page?: string
  count: number
  lastAt: number
}

export interface PrivateEmbed {
  doc: { id: string; title: string }
  link: string
  title: string | null
}

export interface UncheckedEmbeds {
  docs: number
  embeds: number
}

export interface DropLabel {
  id: string
  definitionId: string
  key: string
  number: number
  name: string
  color: string
  icon: string | null
  description: string | null
}

export interface DropDecision {
  id: string
  question: string
  options: {
    title: string
    sourceTitle?: string
    image?: { src: string; alt: string }
    detail?: string
    recommended?: string
  }[]
  multiple?: true
  columns?: number
  note?: string
  decide?: true
}

export interface DropChoice {
  option: number
  title: string
  sourceTitle?: string
}

export interface DropPick {
  id: string
  choices: DropChoice[]
  text?: string
  images?: CommentAttachment[]
  question: string
  version: number
  at: number
  by: string | null
  image?: string
  beforeEdit?: true
  mine?: true
}

export interface DropPickMessage {
  id: string
  mentions?: string[]
  mentionNames?: Record<string, string>
  body: string
  images?: CommentAttachment[]
  by: string | null
  image?: string
  onBehalfOf?: string
  agent: CommentAgent | null
  version: number
  at: number
  editedAt: number | null
  mine: boolean
  replyTo?: string
}

export interface DropThreadResolution {
  onBehalfOf?: string
  at: number
  by: string | null
  agent: CommentAgent | null
}

export interface DropApproval {
  at: number
  version: number
  by?: string
}

export interface DropUnseen {
  messages?: string[]
  count: number
  at: number
  by: string
}

export interface FolderRowStatus {
  version: number
  asking?: string
  open?: number
  pick?: DropPick
  approval?: DropApproval
}

export interface FolderReviewItem {
  id: string
  link: string
  slug: string
  title: string
  kind: DropKind
  updatedAt: number
  approved: boolean
  unseen?: DropUnseen
  label?: DropLabel | null
  thumbnail?: string
  pr: boolean
  linked?: true
  where?: { id: string; title: string }
}

export interface FolderReview {
  folder: { id: string; link: string; slug: string; title: string }
  at: number
  items: FolderReviewItem[]
  adds?: true
}

export interface GitHubPull {
  url: string
  repo: string
  number: number
}

export interface AppServer {
  command: string[]
  env?: Record<string, string>
  connections?: Record<string, string>
}

export interface ConnectionApproval {
  version: number
  names: string[]
  by: string
  byName: string
  at: number
}

export interface AppConnections {
  names: string[]
  unknown?: string[]
  approved: boolean
  approval?: Pick<ConnectionApproval, "byName" | "at">
  canApprove: boolean
  public: boolean
}

export const APP_ARCHIVE_PATH = "__drop/archive"

export interface PreviewPulls {
  repo: string
  label: string
}

export interface PullDiff {
  files: { path: string; patch?: string; status?: string; previousPath?: string }[]
  comments: { n: number; path: string; side: "additions" | "deletions"; lineNumber: number }[]
}

export interface PullDrop {
  id: string
  title: string
  kind: DropKind
  path: string
  pending: number
  reviewed: boolean
}

export type GitHubReviewLink = { connected: boolean } & (GitHubPull | { previews: PreviewPulls })

export interface GitHubActor {
  login: string
  id: string
  name?: string
  avatarUrl?: string
  url?: string
  isBotHint: boolean
}

type GitHubReviewState = "approved" | "changes_requested" | "commented" | "pending" | "dismissed" | "unknown"
type GitHubCheckState = "pending" | "success" | "failure" | "neutral" | "unknown"

export type PullTicket = Omit<Ticket, "createdAt" | "updatedAt">

export interface GitHubPullDetails {
  number: number
  title: string
  body?: string
  state: "open" | "closed" | "merged" | "unknown"
  isDraft: boolean
  author?: GitHubActor
  branches?: { head: { ref: string; sha?: string }; base: { ref: string; sha?: string } }
  labels: { name: string; colour?: string; description?: string }[]
  stats?: { additions?: number; deletions?: number; changedFileCount?: number; commitCount?: number }
  url?: string
  createdAt?: string
  updatedAt?: string
  closedAt?: string
  mergedAt?: string
  mergedBy?: GitHubActor
  mergeState?: string
}

export interface GitHubReviewer {
  actor: GitHubActor
  state: GitHubReviewState
  isTeam?: boolean
}

export interface GitHubChecks {
  summary: { state: "pending" | "success" | "failure" | "unknown"; total?: number; failed?: number; url?: string }
  items: { id: string; name: string; state: GitHubCheckState; url?: string; startedAt?: string; completedAt?: string }[]
}

type GitHubMessage<T> = Pick<
  T,
  Extract<keyof T, "id" | "body" | "authorId" | "authorName" | "authorImage" | "createdAt">
> & {
  url?: string
}

export interface GitHubComment extends GitHubMessage<DropComment>, Pick<DropComment, "kind" | "resolved"> {
  source: "github"
  path?: string
  line?: number
  startLine?: number
  side?: "left" | "right"
  outdated?: boolean
  replies: GitHubMessage<CommentReply>[]
}

export interface GitHubPullEvent {
  id: string
  kind: "commit" | "review" | "state_change" | "other"
  kindRaw: string
  summary: string
  occurredAt: string
  actor?: GitHubActor
  detail?:
    | { type: "review"; state: GitHubReviewState; stateRaw?: string; body?: string }
    | { type: "state_change"; state?: GitHubPullDetails["state"]; draft?: boolean; reason?: string }
  url?: string
}

export interface GitHubSectionError {
  code: "rate_limited" | "forbidden" | "unreachable"
  message: string
  retryAt?: string
}

export type GitHubTruncated = "reviewers" | "comments" | "events"

export interface GitHubPullRead {
  pull: GitHubPull
  details?: GitHubPullDetails
  reviewers?: GitHubReviewer[]
  checks?: GitHubChecks
  comments?: GitHubComment[]
  events?: GitHubPullEvent[]
  errors: Partial<Record<"details" | "reviewers" | "checks" | "comments" | "events", GitHubSectionError>>
  truncated?: GitHubTruncated[]
}

export type DiffDetail = Pick<DropDetail, "kind" | "version" | "filename" | "size" | "content" | "url">

export interface DropDetail extends DropSummary {
  revision?: string
  siteScreenshot?: boolean
  lifetimeFixed?: boolean
  isOwner: boolean
  canTrash: boolean
  canComment: boolean
  mine?: boolean
  canEdit: boolean
  liveDocumentId?: string
  unpublishedEdits?: true
  editNote?: string
  content?: string
  excerpt?: string
  html?: string
  url?: string
  files?: Record<string, string>
  sizes?: Record<string, number>
  contentOrigin?: string
  contentGrant?: string
  serverOrigin?: string
  connections?: AppConnections
  standaloneApp?: boolean
  versions: DropVersion[]
  attachments?: DropAttachment[]
  ancestors: DropCrumb[]
  children?: DropSummary[]
  gallery?: DropGalleryItem[]
  folderReview?: FolderReview
  approval?: DropApproval | null
  decisions?: (DropDecision & {
    pick: DropPick | null
    thread: DropPickMessage[]
    votes?: DropPick[]
    voters?: PollVoter[]
    resolved?: DropThreadResolution
  })[]
  previousDecisionAnswers?: DropPick[]
  pageActions?: PageAction[]
  decisionsRevisedAt?: number
  siteUrl?: string
  views?: Record<ViewerKind, number>
  resources?: DropResource[]
  quiz?: DropQuiz
  install?: SkillInstall
  errors?: DropRuntimeError[]
  githubReview?: GitHubReviewLink
}

export interface SkillInstall {
  link: string
  slug: string
  skills?: number
  skill?: string
}

export interface QuizAnswer {
  choice: string[]
  correct: boolean | null
  note?: string
}

export interface PollVoter {
  name: string
  image?: string
}

export interface QuizResult {
  counts: Record<string, number>
  total: number
  voters?: Record<string, PollVoter[]>
}

export interface DropQuiz {
  answers: Record<string, QuizAnswer>
  results: Record<string, QuizResult>
}

export interface QuizSaved {
  answer: QuizAnswer
  applied?: boolean
  results?: QuizResult
}

export interface DropComment extends CommentMessageFields {
  messageId: string
  updatedAt: number
  n: number
  kind: "text" | "image" | "area" | "page"
  areaLayout?: "plain"
  imageKey?: string
  selector: string
  ox: number
  oy: number
  ow: number
  oh: number
  quote: string | null
  detached?: boolean
  inheritedAnchor?: boolean
  quoteContext?: { prefix: string; suffix: string }
  suggestion: string | null
  at: number | null
  pdfPage: number | null
  ink: Ink | null
  changes: MoveChange[] | null
  label: string | null
  page: string | null
  build?: ReviewBuild
  fields?: FieldValues
  resolved: boolean
  resolvedAt: number | null
  resolvedBy: { id: string; name: string; agent: CommentAgent | null } | null
  version: number
  quickReplies?: string[]
  threadedAt?: number
  replies: CommentReply[]
  people: { id: string; name: string; username?: string; kind?: "agent" | "user"; image: string | null }[]
}

interface CommentMessageFields {
  id: string
  body: string
  authorId: string
  authorName: string
  authorImage: string | null
  authorEmail?: string
  agent: CommentAgent | null
  mentions: string[]
  mentionNames?: Record<string, string>
  createdAt: number
  editedAt: number | null
  mine: boolean
  attachments: CommentAttachment[]
  requestId?: string
  delivery?: CommentDelivery
}

export interface CommentReply extends CommentMessageFields {
  replyTo?: string
}

export interface CommentAgent {
  name: string
  image: string | null
  via?: string
  model?: string
  thread?: string
}

export interface AgentDraftDetail {
  rev: number
  base: number
  version: number
  updatedAt: number
  author: { name: string; image: string | null }
  agent: CommentAgent | null
  content: string
  html: string
}

export interface CommentAttachment {
  id: string
  filename: string
  contentType: string
  size: number
  url: string
}

export interface SiteReviewItem extends DropComment {
  elementImageKey?: string
  requestId?: string
  screenshot: { id: string; link: string; slug: string; url: string } | null
  markedScreenshot?: string
  spot: { x: number; y: number } | null
}

interface ReviewParticipant {
  participant: string
  name: string
  image: string | null
  agent?: string
}

export interface ReviewThread {
  n: number
  messageId: string
  requestId?: string
  body: string
  fields?: FieldValues
  author: ReviewParticipant
  createdAt: number
  resolved: boolean
  waiting: boolean
  mine: boolean
  canResolve: boolean
  page: string | null
  element: { selector: string; imageKey?: string; label: string | null } | null
  spot: { x: number; y: number } | null
  box: { ox: number; oy: number; ow: number; oh: number }
  screenshot: string | null
  markedScreenshot?: string
  images: { id: string; filename: string }[]
  replies: {
    id: string
    author: ReviewParticipant
    body: string
    createdAt: number
    images: { id: string; filename: string }[]
  }[]
}

export interface SkillSummary {
  name: string
  description: string
  enabled: boolean
  source: string
}

export interface ConnectedAgent {
  id: string
  name: string
  extension: boolean
  connectedAt: number | null
}

export interface Viewer {
  id: string
  name: string
  username?: string | null
  email: string
  image: string | null
  role: Role
  expiry: { days: number; custom: boolean }
  mode: DropMode
  publicLinks: boolean
  skills: number
  consoleUsers?: string
  homeLink?: { label: string; href: string }
  teams?: ViewerTeam[]
  billing?: { freeMembers: number; annual: boolean }
  paid?: boolean
}

interface ViewerTeam {
  fieldsUrl?: string
  id: string
  name: string
  slug: string
  role: "owner" | "admin" | "member"
  paid: boolean
  pastDue: boolean
}
