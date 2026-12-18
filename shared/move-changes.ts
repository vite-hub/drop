import * as v from "valibot"
import { formatMoveChange, MOVE_GUIDE, type MoveChange, MoveChangeSchema } from "movemode/change"
import type { DropComment } from "./types"

type Moved = Pick<DropComment, "changes">

const Stored = v.pipe(v.string(), v.parseJson(), v.array(MoveChangeSchema))
export function storedChanges(text: string | null) {
  const parsed = v.safeParse(Stored, text)
  return parsed.success ? parsed.output : null
}

export const changeLines = (comment: Moved, indent = "   ") =>
  (comment.changes ?? [])
    .map((change) => `\n${indent}Changed in Move: ${formatMoveChange(change).replace(/\n/g, `\n${indent}  `)}`)
    .join("")

export const moveGuide = (comments: Moved[]) =>
  comments.some((comment) => comment.changes?.length) ? `\n\n${MOVE_GUIDE}` : ""

export const noWords = (comment: Pick<DropComment, "suggestion" | "changes">) =>
  comment.suggestion == null && !comment.changes?.length ? "(no words, only the image)" : "(no note)"

export const changeVerbs = (change: MoveChange) =>
  [change.removed && "removed", change.move && "moved", change.shift && "nudged", change.text && "reworded"]
    .filter(Boolean)
    .join(", ")
