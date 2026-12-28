import { MoveChangeSchema } from "movemode/change"
import { InkSchema } from "vite-hub/comments/anchor"
import * as v from "valibot"
import { WriterAgentInput } from "./agent"
import { CARD_REASONS } from "./content-unavailable"
import { LIFETIMES, MAX_KEEP_REASON } from "./expiry"
import { MAX_SLUG, slugify } from "./links"
import { PageActionsInput } from "./page-actions"
import { fileSizeError, MAX_DOCUMENT_BYTES, MAX_FILE_BYTES, MIB } from "./quotas"
import { FieldValuesSchema } from "./comment-fields"
import { MAX_REVIEW_PAGE, REVIEW_COMMIT, REVIEW_PR, SITE_ADDRESS_RULE, siteAddress } from "./review"
import { SHARES } from "./share"
import { DROP_KINDS } from "./types"
import { MAX_USAGE_COUNTS, UI_CONTROLS, UI_MODES, UI_VIAS } from "./ui-usage"

export { MAX_FILE_BYTES }

export const MAX_COMMENT_IMAGES = 4
export const MAX_ANSWER_TEXT = 100_000
export const COMMENT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const

export const PublishBaseSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1))

export const InboxFollowSchema = v.object({
  dropId: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(64), v.description("A site review or folder id."))),
  folderId: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.maxLength(64),
      v.description("Folder id from list_folders. Omit when using dropId."),
    ),
  ),
  follow: v.boolean(),
  queue: v.optional(v.pipe(v.boolean(), v.description("Use a folder you own as an Inbox queue."))),
})

export const NewDocSchema = v.pipe(
  v.object({
    share: v.optional(v.picklist(SHARES)),
    folder: v.optional(v.pipe(v.string(), v.maxLength(600))),
    filename: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
    content: v.pipe(
      v.string(),
      v.maxLength(MAX_DOCUMENT_BYTES, `The file exceeds the ${MAX_DOCUMENT_BYTES / MIB} MiB limit.`),
    ),
    title: v.optional(v.string()),
    supersedes: v.optional(v.string()),
    base: v.optional(PublishBaseSchema),
    revision: v.optional(v.string()),
    actions: v.optional(PageActionsInput),
  }),
  v.forward(
    v.partialCheck(
      [["filename"], ["content"]],
      ({ filename, content }) => !fileSizeError({ name: filename, size: content.length }, MAX_FILE_BYTES),
      `The file exceeds the ${MAX_FILE_BYTES / MIB} MiB limit.`,
    ),
    ["content"],
  ),
)

export const PositionSchema = v.pipe(
  v.union([
    v.picklist(["top", "bottom"]),
    v.object({ before: v.pipe(v.string(), v.maxLength(600)) }),
    v.object({ after: v.pipe(v.string(), v.maxLength(600)) }),
  ]),
  v.description(
    'Where the drop goes in its folder, which keeps it there until someone moves it: "top", "bottom", { before: id } or { after: id } for another drop in the same folder. New drops land on top, and a new version keeps its place, so pass "top" to bring a drop back to the top.',
  ),
)

export const OrderSchema = v.pipe(
  v.array(v.pipe(v.string(), v.maxLength(600))),
  v.minLength(1),
  v.maxLength(500),
  v.description(
    "Folders: the ids of drops in it, first to last. They go to the top in that order and the others keep theirs below. Use it to rank a whole folder in one call.",
  ),
)

export const DropPatchSchema = v.object({
  agent: v.optional(WriterAgentInput),
  share: v.optional(v.picklist(SHARES)),
  description: v.optional(v.pipe(v.string(), v.maxLength(2000, "Keep the description under 2,000 characters."))),
  url: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  title: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(160))),
  slug: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(MAX_SLUG),
      v.check((value) => slugify(value) !== "", "Use letters or numbers in the slug."),
    ),
  ),
  lifetime: v.optional(v.picklist(LIFETIMES)),
  keepReason: v.optional(
    v.pipe(v.string(), v.maxLength(MAX_KEEP_REASON, `Keep the reason under ${MAX_KEEP_REASON} characters.`)),
  ),
  renew: v.optional(v.literal(true)),
  trashed: v.optional(v.boolean()),
  folder: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(600)))),
  position: v.optional(PositionSchema),
  order: v.optional(OrderSchema),
})

export const FolderSchema = v.object({
  title: v.pipe(v.string(), v.trim(), v.minLength(1, "Name the folder."), v.maxLength(160)),
  description: v.optional(
    v.pipe(v.string(), v.trim(), v.maxLength(2000, "Keep the description under 2,000 characters.")),
  ),
  team: v.optional(v.boolean()),
  teamId: v.optional(v.pipe(v.string(), v.maxLength(100))),
  folder: v.optional(v.pipe(v.string(), v.maxLength(600))),
})

export const AppSchema = v.object({
  id: v.optional(v.string()),
  base: v.optional(PublishBaseSchema),
  name: v.optional(v.pipe(v.string(), v.maxLength(160))),
  slug: v.optional(v.pipe(v.string(), v.maxLength(MAX_SLUG))),
  files: v.record(v.string(), v.string()),
  removes: v.optional(v.pipe(v.array(v.string()), v.maxLength(200))),
})

export const MentionsSchema = v.optional(v.pipe(v.array(v.pipe(v.string(), v.maxLength(200))), v.maxLength(20)), [])

const thousandths = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1000))

export const MAX_COMMENT_LABEL = 200

const RequestIdSchema = v.optional(v.pipe(v.string(), v.uuid()))
const SenderSchema = v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(100)))

export const ReviewBuildSchema = v.object({
  pr: v.optional(v.pipe(v.string(), v.regex(REVIEW_PR))),
  commit: v.optional(v.pipe(v.string(), v.regex(REVIEW_COMMIT))),
})

export const ImageKeySchema = v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(64)))

const contextText = v.pipe(v.string(), v.maxLength(32))
export const QuoteContextSchema = v.optional(v.object({ prefix: contextText, suffix: contextText }))

export const MAX_MOVE_CHANGES = 20
export const MoveChangesSchema = v.pipe(v.array(MoveChangeSchema), v.minLength(1), v.maxLength(MAX_MOVE_CHANGES))

export const SitePageCommentSchema = v.pipe(
  v.object({
    agent: v.optional(WriterAgentInput),
    kind: v.picklist(["text", "image", "area", "page"]),
    areaLayout: v.optional(v.literal("plain")),
    imageKey: ImageKeySchema,
    selector: v.pipe(v.string(), v.maxLength(2000)),
    ox: thousandths,
    oy: thousandths,
    ow: v.optional(thousandths, 0),
    oh: v.optional(thousandths, 0),
    quote: v.optional(v.pipe(v.string(), v.maxLength(2000))),
    quoteContext: QuoteContextSchema,
    label: v.optional(v.pipe(v.string(), v.maxLength(MAX_COMMENT_LABEL))),
    page: v.optional(v.pipe(v.string(), v.maxLength(MAX_REVIEW_PAGE + 300))),
    build: v.optional(ReviewBuildSchema),
    suggestion: v.optional(v.pipe(v.string(), v.maxLength(2000))),
    at: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(86_400))),
    pdfPage: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100_000))),
    ink: v.optional(InkSchema),
    changes: v.optional(MoveChangesSchema),
    body: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(4000)), ""),
    fields: v.optional(FieldValuesSchema),
    mentions: MentionsSchema,
    requestId: RequestIdSchema,
    as: SenderSchema,
  }),
  v.check(
    (input) => input.ox + input.ow <= 1000 && input.oy + input.oh <= 1000,
    "The area must stay inside its anchor.",
  ),
  v.check(
    (input) => input.kind !== "area" || input.ow > 0 === input.oh > 0,
    "An area needs both a width and a height.",
  ),
  v.check(
    (input) =>
      input.kind !== "page" || (!input.selector && !input.ox && !input.oy && !input.ow && !input.oh && !input.quote),
    "A comment on the whole page points at nothing in it.",
  ),
  v.check(
    (input) => input.suggestion === undefined || (input.kind === "text" && Boolean(input.quote)),
    "A suggestion replaces selected text.",
  ),
  v.check(
    (input) => input.ink === undefined || (input.kind === "area" && input.ow > 0),
    "The Marker's strokes go on an area.",
  ),
  v.check(
    (input) => input.changes === undefined || (input.kind === "area" && input.ow > 0),
    "What Move changed goes on an area.",
  ),
  v.check((input) => input.at === undefined || input.kind === "image", "A video's frame takes a spot or an area."),
  v.check((input) => input.pdfPage === undefined || input.kind === "image", "A PDF's page takes a spot or an area."),
  v.check(
    (input) => input.at === undefined || input.pdfPage === undefined,
    "A comment is on a frame or a page, not both.",
  ),
)

export const CommentSchema = v.pipe(
  SitePageCommentSchema,
  v.check(({ build }) => !build, "Only a site comment can name a build."),
  v.check(({ page }) => !page || page.length <= 300, "The page must be at most 300 characters."),
)

const dimension = v.pipe(v.number(), v.minValue(0), v.maxValue(100_000))

const ReviewEnvironmentSchema = v.object({
  viewport: v.object({ width: dimension, height: dimension }),
  devicePixelRatio: v.pipe(v.number(), v.minValue(0), v.maxValue(16)),
  userAgent: v.pipe(v.string(), v.maxLength(512)),
  buildMeta: v.optional(v.pipe(v.string(), v.maxLength(512))),
})

const reviewMessage = {
  agent: v.optional(WriterAgentInput),
  body: v.pipe(v.string(), v.trim(), v.minLength(1, "Write a comment."), v.maxLength(4000)),
  requestId: RequestIdSchema,
  as: SenderSchema,
  page: v.pipe(v.string(), v.startsWith("/"), v.maxLength(MAX_REVIEW_PAGE)),
  build: v.optional(ReviewBuildSchema),
  fields: v.optional(FieldValuesSchema),
  environment: v.optional(ReviewEnvironmentSchema),
}

export const ReviewElementFields = {
  imageKey: ImageKeySchema,
  selector: v.optional(v.pipe(v.string(), v.maxLength(2000)), ""),
  label: v.optional(v.pipe(v.string(), v.maxLength(MAX_COMMENT_LABEL))),
  spot: v.optional(v.object({ x: thousandths, y: thousandths })),
}

const ReviewAreaSchema = v.pipe(
  v.object({
    ...reviewMessage,
    kind: v.optional(v.literal("area")),
    ...ReviewElementFields,
    ox: thousandths,
    oy: thousandths,
    ow: thousandths,
    oh: thousandths,
    viewport: v.object({
      width: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(20_000)),
      height: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(20_000)),
    }),
  }),
  v.check((input) => input.ox + input.ow <= 1000 && input.oy + input.oh <= 1000, "The area must stay inside the page."),
  v.check((input) => input.ow > 0 && input.oh > 0, "An area needs a width and a height."),
)

export const ReviewCommentSchema = v.variant("kind", [
  v.object({ ...reviewMessage, kind: v.literal("page") }),
  ReviewAreaSchema,
])

export const ReviewSitesSchema = v.object({
  origin: v.pipe(v.string(), v.maxLength(300)),
})

export const ReviewTokenSchema = v.object({
  origin: v.pipe(v.string(), v.maxLength(300)),
  choice: v.pipe(v.string(), v.maxLength(2048)),
  name: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(60))),
})

export const NotesTargetsSchema = v.object({
  origin: v.pipe(v.string(), v.maxLength(300)),
})

export const NotesSessionSchema = v.object({
  origin: v.pipe(v.string(), v.maxLength(300)),
  target: v.pipe(v.string(), v.maxLength(64)),
  create: v.optional(v.boolean()),
})

export const ReviewOpenSchema = v.union([
  v.object({
    token: v.pipe(v.string(), v.maxLength(2048)),
    prompt: v.optional(v.boolean()),
    path: v.optional(v.pipe(v.string(), v.startsWith("/"), v.maxLength(MAX_REVIEW_PAGE))),
    comment: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(1))),
  }),
  v.object({ doc: v.pipe(v.string(), v.maxLength(2048)) }),
  v.object({ tour: v.pipe(v.string(), v.url(), v.maxLength(4096)) }),
])

export const SiteSchema = v.object({
  url: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, "Enter the site's address."),
    v.maxLength(300),
    v.check((url) => siteAddress(url) !== null, SITE_ADDRESS_RULE),
  ),
  title: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(160))),
  folder: v.optional(v.pipe(v.string(), v.maxLength(600))),
})

export const CommentPatchSchema = v.object({ resolved: v.boolean(), agent: v.optional(WriterAgentInput) })

export const CommentReplySchema = v.object({
  agent: v.optional(WriterAgentInput),
  body: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(4000)), ""),
  mentions: MentionsSchema,
  requestId: RequestIdSchema,
  as: SenderSchema,
})

export const CommentEditSchema = v.object({
  agent: v.optional(WriterAgentInput),
  body: v.pipe(v.string(), v.trim(), v.minLength(1, "Write a comment."), v.maxLength(4000)),
  mentions: MentionsSchema,
})

export const SkillPatchSchema = v.object({ enabled: v.boolean("Say whether the skill is enabled.") })

export type CodeImageInput = v.InferOutput<typeof CodeImageSchema>
export type CommentInput = v.InferOutput<typeof CommentSchema>
export type ReviewBuild = v.InferOutput<typeof ReviewBuildSchema>
export type ReviewCommentInput = v.InferOutput<typeof ReviewCommentSchema>

export const CodeImageSchema = v.strictObject({
  code: v.pipe(
    v.string(),
    v.minLength(1, "Send some code."),
    v.maxLength(20_000, "Code images take at most 20,000 characters."),
  ),
  format: v.optional(v.picklist(["png", "svg"], "Format must be png or svg.")),
  language: v.optional(v.string()),
  scale: v.optional(v.picklist([2, 4, 6], "Scale must be 2, 4, or 6."), 4),
  theme: v.optional(v.string()),
})

export const ReportSchema = v.object({
  target: v.pipe(v.string(), v.maxLength(600), v.regex(/^\/(d|f)\//)),
  reason: v.picklist(["phishing", "malware", "spam", "copyright", "illegal/CSAM", "other"]),
  details: v.pipe(v.string(), v.trim(), v.minLength(1, "Describe the problem."), v.maxLength(4000)),
  email: v.optional(v.union([v.literal(""), v.pipe(v.string(), v.email(), v.maxLength(254))])),
})
export const ReviewSchema = v.object({ action: v.picklist(["approve", "reject"]) })
export const ReportActionSchema = v.object({ action: v.picklist(["dismiss", "quarantine", "ban"]) })

export const PeeksQuerySchema = v.object({ ids: v.pipe(v.string(), v.maxLength(90 * 24)) })

export const DropsQuerySchema = v.object({
  omit: v.optional(v.string()),
  q: v.optional(v.string()),
  kind: v.optional(v.string()),
  folder: v.optional(v.pipe(v.string(), v.maxLength(600))),
  trash: v.optional(v.string()),
  shared: v.optional(v.string()),
  folders: v.optional(v.string()),
  pinned: v.optional(v.string()),
  limit: v.optional(v.pipe(v.string(), v.regex(/^[1-9]\d{0,2}$/))),
})

export const DropTreeQuerySchema = v.object({
  omit: v.optional(v.string()),
  open: v.optional(v.pipe(v.string(), v.maxLength(100))),
})

export const SearchQuerySchema = v.object({ q: v.optional(v.string()), kind: v.optional(v.string()) })
export const LinkQuerySchema = v.object({ v: v.optional(v.string()) })
export const ReviewCommentsQuerySchema = v.object({ page: v.optional(v.string()) })

export const RuntimeErrorSchema = v.object({
  kind: v.picklist(["error", "rejection", "console", "load"]),
  message: v.pipe(v.string(), v.minLength(1), v.maxLength(500)),
  source: v.optional(v.pipe(v.string(), v.maxLength(300))),
  page: v.optional(v.pipe(v.string(), v.maxLength(300))),
})

export const SIGN_IN_MODES = ["proxy", "github"] as const
const failure = {
  code: v.optional(v.pipe(v.string(), v.regex(/^[A-Za-z][\w.]{0,59}$/))),
  status: v.optional(v.pipe(v.number(), v.integer(), v.minValue(100), v.maxValue(599))),
}
export const ClientEventSchema = v.variant("event", [
  v.strictObject({ event: v.literal("card.shown"), reason: v.picklist(CARD_REASONS) }),
  v.strictObject({
    event: v.literal("signin.clicked"),
    mode: v.picklist(SIGN_IN_MODES),
    via: v.picklist(["button", "card"]),
  }),
  v.strictObject({
    event: v.picklist(["signin.switch_account", "consent.allowed", "consent.denied", "consent.invalid_link"]),
  }),
  v.strictObject({ event: v.picklist(["signin.failed", "consent.failed"]), ...failure }),
  v.strictObject({
    event: v.literal("ui.usage"),
    counts: v.pipe(
      v.array(
        v.strictObject({
          kind: v.picklist(DROP_KINDS),
          mode: v.picklist(UI_MODES),
          control: v.picklist([...UI_CONTROLS, "shape"]),
          via: v.picklist(UI_VIAS),
          count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)),
        }),
      ),
      v.minLength(1),
      v.maxLength(MAX_USAGE_COUNTS),
    ),
  }),
])
