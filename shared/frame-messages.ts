import { InkSchema } from "vite-hub/comments/anchor"
import * as v from "valibot"
import { DRAFT_ID, DraftAnchor } from "./draft-blocks"
import { MAX_PAGE_PROMPT, PageActionId } from "./page-actions"
import { MAX_QUIZ_BLOCKS, QuizAnswerInput, QuizId } from "./quiz"
import { ImageKeySchema, MAX_ANSWER_TEXT, MoveChangesSchema, QuoteContextSchema, ReviewElementFields } from "./schemas"

export const PresenceSelection = v.pipe(
  v.object({
    selector: v.pipe(v.string(), v.maxLength(1000)),
    start: v.pipe(v.number(), v.integer(), v.minValue(0)),
    end: v.pipe(v.number(), v.integer(), v.minValue(1)),
  }),
  v.check((selection) => selection.end > selection.start),
)
export type PresenceSelection = v.InferOutput<typeof PresenceSelection>

export const EditPoint = v.object({
  blocks: v.array(v.tuple([v.string(), v.string()])),
  index: v.pipe(v.number(), v.integer(), v.minValue(0)),
  offset: v.pipe(v.number(), v.integer(), v.minValue(0)),
})
export type EditPoint = v.InferOutput<typeof EditPoint>

const EditId = v.pipe(v.number(), v.integer(), v.minValue(1))

const Rect = v.object({ left: v.number(), top: v.number(), right: v.number(), bottom: v.number() })
const path = { path: v.string() }

const MAX_VARIANTS = 100

const RuntimeErrorKind = v.picklist(["error", "rejection", "console", "load"])

export const FrameMessage = v.variant("type", [
  v.object({ type: v.literal("ready") }),
  v.object({ type: v.literal("document-visible") }),
  v.object({ type: v.literal("document-loaded") }),
  v.object({
    type: v.literal("scroll-at"),
    id: v.pipe(v.string(), v.maxLength(300)),
    top: v.pipe(v.number(), v.finite()),
    fraction: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
  }),
  v.object({ type: v.literal("settled") }),
  v.object({ type: v.literal("navigate"), ...path }),
  v.object({ type: v.literal("host"), ...path }),
  v.object({ type: v.literal("location"), ...path }),
  v.object({ type: v.literal("frame-request"), id: v.string(), ...path }),
  v.object({ type: v.literal("page"), page: v.string(), html: v.optional(v.string()) }),
  v.object({ type: v.literal("copy"), text: v.string() }),
  v.object({ type: v.literal("tour"), href: v.pipe(v.string(), v.maxLength(4096)) }),
  v.object({
    type: v.literal("download-png"),
    name: v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9-]{0,119}\.png$/)),
    image: v.pipe(v.blob(), v.mimeType(["image/png"]), v.minSize(8), v.maxSize(16 * 1024 * 1024)),
  }),
  v.object({ type: v.literal("heading"), id: v.pipe(v.string(), v.maxLength(300)), copy: v.optional(v.boolean()) }),
  v.object({
    type: v.literal("question"),
    id: v.pipe(v.string(), v.maxLength(300)),
    inline: v.optional(v.boolean()),
    close: v.optional(v.boolean()),
  }),
  v.object({
    type: v.literal("question-input"),
    id: v.pipe(v.string(), v.maxLength(300)),
    version: v.pipe(v.number(), v.integer()),
    action: v.picklist(["answer", "draft"]),
    value: v.union([v.pipe(v.number(), v.integer(), v.minValue(0)), v.pipe(v.string(), v.maxLength(MAX_ANSWER_TEXT))]),
  }),
  v.object({
    type: v.literal("questions"),
    placed: v.pipe(v.array(v.pipe(v.string(), v.maxLength(300))), v.maxLength(200)),
    shown: v.pipe(v.array(v.pipe(v.string(), v.maxLength(300))), v.maxLength(200)),
  }),
  v.object({ type: v.literal("edit-at"), id: EditId }),
  v.object({
    type: v.literal("edit-layout"),
    top: v.number(),
    left: v.number(),
    width: v.number(),
    blockTop: v.optional(v.number()),
  }),
  v.object({ type: v.literal("edit-point"), id: EditId, point: v.optional(EditPoint) }),
  v.object({ type: v.literal("draft-prompt"), id: v.pipe(v.string(), v.regex(DRAFT_ID)) }),
  v.object({
    type: v.literal("draft-open"),
    write: v.variant("op", [
      v.object({ op: v.literal("add"), anchor: DraftAnchor, uniquePrefix: v.optional(v.boolean()) }),
      v.object({ op: v.literal("edit"), id: v.pipe(v.string(), v.regex(DRAFT_ID)) }),
      v.object({ op: v.literal("reply"), id: v.pipe(v.string(), v.regex(DRAFT_ID)) }),
    ]),
    source: v.pipe(v.string(), v.maxLength(20_000)),
    rect: Rect,
  }),
  v.object({ type: v.literal("draft-rect"), rect: Rect }),
  v.object({
    type: v.literal("draft-act"),
    act: v.picklist(["delete", "use-notes", "use-reply"]),
    id: v.pipe(v.string(), v.regex(DRAFT_ID)),
  }),
  v.object({ type: v.literal("doc-action"), action: v.picklist(["markdown", "download", "pdf", "comments"]) }),
  v.object({ type: v.literal("doc-open"), id: v.pipe(v.string(), v.regex(/^[\w-]{1,64}$/)) }),
  v.object({ type: v.literal("doc-intent") }),
  v.object({ type: v.literal("doc-copied"), ok: v.boolean(), error: v.optional(v.pipe(v.string(), v.maxLength(300))) }),
  v.object({ type: v.literal("doc-folder") }),
  v.object({ type: v.literal("activity") }),
  v.object({
    type: v.literal("media-time"),
    index: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99)),
    source: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
    at: v.pipe(v.number(), v.minValue(0)),
    duration: v.pipe(v.number(), v.minValue(0)),
  }),
  v.object({
    type: v.literal("pointer"),
    at: v.nullable(
      v.object({
        selector: v.pipe(v.string(), v.maxLength(1000)),
        x: v.pipe(v.number(), v.integer(), v.minValue(-1000), v.maxValue(2000)),
        y: v.pipe(v.number(), v.integer(), v.minValue(-1000), v.maxValue(2000)),
      }),
    ),
  }),
  v.object({
    type: v.literal("selected"),
    at: v.nullable(PresenceSelection),
    scope: v.number(),
    path: v.nullable(v.string()),
  }),
  v.object({ type: v.literal("files"), paths: v.pipe(v.array(v.string()), v.maxLength(100)) }),
  v.object({ type: v.literal("embeds"), links: v.pipe(v.array(v.string()), v.maxLength(20)) }),
  v.object({
    type: v.literal("embed-page"),
    link: v.pipe(v.string(), v.maxLength(200)),
    page: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)),
  }),
  v.variant("clear", [
    v.object({ type: v.literal("selection"), clear: v.literal(true) }),
    v.object({
      type: v.literal("selection"),
      clear: v.optional(v.literal(false)),
      quote: v.string(),
      quoteContext: QuoteContextSchema,
      selector: v.string(),
      label: v.string(),
      rect: Rect,
    }),
  ]),
  v.object({ type: v.literal("page-click") }),
  v.strictObject({ __drop: v.literal(true), type: v.literal("agent-action"), id: PageActionId }),
  v.strictObject({
    __drop: v.literal(true),
    type: v.literal("agent-suggest"),
    text: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_PAGE_PROMPT)),
  }),
  v.object({
    type: v.literal("draft-place"),
    rail: v.boolean(),
    pin: v.optional(v.literal(true)),
    id: v.optional(v.string()),
    rect: Rect,
  }),
  v.object({
    type: v.literal("image"),
    src: v.string(),
    alt: v.string(),
    embed: v.optional(v.string()),
    imageKey: ImageKeySchema,
    selector: v.string(),
    label: v.string(),
    rect: v.optional(Rect),
  }),
  v.object({
    type: v.literal("area"),
    kind: v.optional(v.picklist(["area", "image"])),
    areaLayout: v.optional(v.literal("plain")),
    imageKey: ImageKeySchema,
    selector: v.string(),
    label: v.string(),
    ox: v.number(),
    oy: v.number(),
    ow: v.number(),
    oh: v.number(),
    rect: Rect,
    shot: v.optional(v.number()),
    quote: v.optional(v.pipe(v.string(), v.maxLength(2000))),
    ink: v.optional(v.fallback(v.nullable(InkSchema), null)),
    changes: v.optional(MoveChangesSchema),
  }),
  v.object({ type: v.literal("area-shot"), shot: v.number(), image: v.nullable(v.blob()) }),
  v.object({ type: v.literal("tool"), tool: v.picklist(["browse", "comment", "measure", "mark", "move"]) }),
  v.object({ type: v.literal("marks"), count: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
  v.object({ type: v.literal("mark-retry") }),
  v.object({ type: v.literal("moves"), undo: v.boolean(), redo: v.boolean(), rev: v.number() }),
  v.object({ type: v.literal("move-over") }),
  v.object({ type: v.literal("drawing"), on: v.boolean() }),
  v.object({
    type: v.literal("marker"),
    id: v.string(),
    clientX: v.number(),
    clientY: v.number(),
    focused: v.optional(v.boolean()),
  }),
  v.object({ type: v.literal("unplaced"), ids: v.array(v.string()) }),
  v.object({
    type: v.literal("morphed"),
    changed: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
    fallback: v.optional(v.literal(true)),
  }),
  v.object({
    type: v.literal("touch"),
    phase: v.picklist(["start", "move", "end", "cancel"]),
    x: v.pipe(v.number(), v.finite()),
    y: v.pipe(v.number(), v.finite()),
  }),
  v.object({ type: v.literal("menu"), x: v.number(), y: v.number() }),
  v.object({
    type: v.literal("pull"),
    phase: v.picklist(["start", "move", "end", "cancel"]),
    y: v.pipe(v.number(), v.finite()),
    at: v.pipe(v.number(), v.finite()),
  }),
  v.object({
    type: v.literal("viewer-shortcut"),
    key: v.pipe(v.string(), v.regex(/^(?:undo|(?:Shift\+)?[A-Z])$/)),
  }),
  v.object({
    type: v.literal("key"),
    key: v.picklist([
      "Escape",
      "meta_k",
      "c",
      "e",
      "v",
      "r",
      "s",
      "u",
      "x",
      "b",
      "p",
      "a",
      "t",
      "z",
      "j",
      "k",
      "l",
      "m",
      "d",
      "D",
      "[",
      "]",
      "ArrowLeft",
      "ArrowRight",
      ...(["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const),
    ]),
    tool: v.optional(v.picklist(["browse", "comment", "measure", "mark", "move"])),
  }),
  v.object({
    type: v.literal("runtime-error"),
    kind: RuntimeErrorKind,
    message: v.string(),
    source: v.optional(v.string()),
  }),
  v.pipe(
    v.object({
      type: v.literal("variants"),
      variants: v.pipe(
        v.array(
          v.object({
            id: v.pipe(v.string(), v.maxLength(200)),
            label: v.pipe(v.string(), v.maxLength(200)),
            note: v.pipe(v.string(), v.maxLength(500)),
          }),
        ),
        v.minLength(1),
        v.maxLength(MAX_VARIANTS),
      ),
      current: v.pipe(v.number(), v.integer(), v.minValue(0)),
      canvas: v.boolean(),
      immersive: v.optional(v.boolean()),
      zoom: v.pipe(v.number(), v.minValue(0), v.maxValue(1000)),
      tool: v.optional(v.picklist(["move", "hand"])),
      view: v.optional(v.pipe(v.string(), v.maxLength(400), v.regex(/^(@.+,-?[\d.]+,-?[\d.]+,[\d.]+z)?$/))),
    }),
    v.check((message) => message.current < message.variants.length),
  ),
])

export const EMBED_PAGES = 500
export type EmbedLink = { x: number; y: number; w: number; h: number; href: string }
export type EmbedPin = { n: number; x: number; y: number; w?: number; h?: number; resolved?: true }
export type EmbedData =
  | { kind: "html"; html: string }
  | { kind: "pdf"; pages: number; title: string; href: string }
  | { kind: "image"; data: Blob }
  | { kind: "video"; data: Blob; mime: string }
  | { error: string; href?: string }
type EmbedPage = {
  page: number
  src: string
  width: number
  height: number
  links: EmbedLink[]
  pins: EmbedPin[]
}
export type EmbedMessage =
  | ({ type: "embed-data"; link: string } & EmbedData)
  | ({ type: "embed-page-data"; link: string } & EmbedPage)
  | { type: "embed-page-data"; link: string; page: number; error: string }

const QuizMessage = v.variant("type", [
  v.object({
    type: v.literal("comark-quiz:ready"),
    detail: v.object({
      ids: v.pipe(
        v.array(v.string()),
        v.transform((ids) => ids.filter((id) => v.is(QuizId, id)).slice(0, MAX_QUIZ_BLOCKS)),
      ),
    }),
  }),
  v.object({ type: v.literal("comark-quiz:answer"), detail: QuizAnswerInput }),
])

export type FrameMessage = v.InferOutput<typeof FrameMessage> | v.InferOutput<typeof QuizMessage>

const Marked = v.object({ __drop: v.literal(true) })

export function parseFrameMessage(data: unknown): FrameMessage | null {
  const result = v.is(Marked, data) ? v.safeParse(FrameMessage, data) : v.safeParse(QuizMessage, data)
  return result.success ? result.output : null
}

const ReviewScriptMessage = v.variant("type", [
  v.object({ __drop: v.literal(true), type: v.literal("review-ready") }),
  v.object({
    __drop: v.literal(true),
    type: v.literal("location"),
    path: v.pipe(v.string(), v.startsWith("/")),
    build: v.optional(v.string()),
  }),
  v.object({ __drop: v.literal(true), type: v.literal("key"), key: v.literal("meta_k") }),
  v.object({
    __drop: v.literal(true),
    type: v.literal("described"),
    id: v.pipe(v.number(), v.integer(), v.minValue(1)),
    ...ReviewElementFields,
  }),
])

export function parseReviewScriptMessage(data: unknown) {
  const result = v.safeParse(ReviewScriptMessage, data)
  return result.success ? result.output : null
}
