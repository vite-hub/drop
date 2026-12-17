import * as v from "valibot"
import { MAX_COMMENT_FIELDS } from "./comment-field-limits.js"

const MAX_FIELD_OPTIONS = 50

type FieldValue = string | number | boolean
export type FieldValues = Record<string, FieldValue>

export const FieldValuesSchema = v.record(v.string(), v.union([v.string(), v.number(), v.boolean()]))

const title = v.pipe(
  v.string("Give each field a title."),
  v.trim(),
  v.minLength(1, "Give each field a title."),
  v.maxLength(80, "A title takes at most 80 characters."),
)
const bound = v.optional(v.pipe(v.number(), v.finite()))
const extra = "A field takes type, title, and for its type enum, minimum or maximum."

const Property = v.variant(
  "type",
  [
    v.strictObject(
      {
        type: v.literal("string"),
        title,
        enum: v.optional(
          v.pipe(
            v.array(v.pipe(v.string(), v.minLength(1, "An option can't be empty."), v.maxLength(200))),
            v.minLength(1, "List at least one option in enum."),
            v.maxLength(MAX_FIELD_OPTIONS, `A field takes at most ${MAX_FIELD_OPTIONS} options.`),
            v.check((options) => new Set(options).size === options.length, "Each option in enum must be different."),
          ),
        ),
      },
      extra,
    ),
    v.pipe(
      v.strictObject({ type: v.picklist(["integer", "number"]), title, minimum: bound, maximum: bound }, extra),
      v.check(
        ({ minimum, maximum }) => minimum === undefined || maximum === undefined || minimum <= maximum,
        "A field's minimum can't be greater than its maximum.",
      ),
    ),
    v.strictObject({ type: v.literal("boolean"), title }, extra),
  ],
  "A field's type is string, integer, number or boolean.",
)

export const CommentFieldsSchema = v.pipe(
  v.strictObject(
    {
      type: v.literal("object", 'The schema\'s type must be "object".'),
      required: v.optional(v.array(v.string())),
      properties: v.record(
        v.pipe(
          v.string(),
          v.regex(/^[A-Za-z][\w-]{0,39}$/, "A field's name starts with a letter and takes letters, digits, _ and -."),
        ),
        Property,
      ),
    },
    "The schema takes type, properties and required.",
  ),
  v.check(({ properties }) => Object.keys(properties).length > 0, "Add at least one field to properties."),
  v.check(
    ({ properties }) => Object.keys(properties).length <= MAX_COMMENT_FIELDS,
    `A team takes at most ${MAX_COMMENT_FIELDS} fields.`,
  ),
  v.check(
    ({ required, properties }) => (required ?? []).every((name) => Object.hasOwn(properties, name)),
    "Every name in required must be a field in properties.",
  ),
)

export type CommentFields = v.InferOutput<typeof CommentFieldsSchema>

export function parseCommentFields(input: unknown) {
  const result = v.safeParse(CommentFieldsSchema, input, { abortEarly: true })
  return result.success ? result.output : undefined
}

export function commentFieldsProblem(issue: v.BaseIssue<unknown>) {
  const path = v.getDotPath(issue)
  return path ? `${path}: ${issue.message}` : issue.message
}
