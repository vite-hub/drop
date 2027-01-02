import * as v from "valibot"
import { formatMoveChange, MOVE_GUIDE, type MoveChange, MoveChangeSchema } from "movemode/change"
import type { DropComment } from "./types"

type Moved = Partial<Pick<DropComment, "changes">>

const Stored = v.pipe(v.string(), v.parseJson(), v.array(MoveChangeSchema))
export function storedChanges(text: string | null) {
  const parsed = v.safeParse(Stored, text)
  return parsed.success ? parsed.output : null
}

export const changeLines = (comment: Moved, indent = "   ") =>
  (comment.changes ?? [])
    .map(
      (change, index, all) =>
        `\n${indent}Changed in Move${all.length > 1 ? ` (${index + 1})` : ""}: ${formatMoveChange(change).replace(/\n/g, `\n${indent}  `)}`,
    )
    .join("")

const PICTURE_GUIDE =
  "Numbers on the picture mark each change in the order listed: in Before, and in After with a dashed box where it came from. Older pictures have none."
export const moveGuide = (comments: Moved[]) =>
  comments.some((comment) => comment.changes?.length) ? `\n\n${MOVE_GUIDE} ${PICTURE_GUIDE}` : ""

export const noWords = (comment: Pick<DropComment, "suggestion" | "changes">) =>
  comment.suggestion == null && !comment.changes?.length ? "(no words, only the image)" : "(no note)"

export const changeVerbs = (change: MoveChange) =>
  [change.removed && "removed", change.move && "moved", change.shift && "nudged", change.text && "reworded"]
    .filter(Boolean)
    .join(", ")
