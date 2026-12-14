import { sql } from "drizzle-orm"
import * as v from "valibot"
import type { DropRow } from "./types"
import { isAttachment } from "../nodes"

export const privateNote = (drop: Pick<DropRow, "role" | "ancestors">) =>
  [drop, ...(drop.ancestors ?? [])].some((node) => node.role === "notes" || node.role === "notes-folder")

export const canManageInvitations = (drop: DropRow) =>
  !drop.expired &&
  !drop.ownerBanned &&
  !drop.quarantinedAt &&
  !drop.draftImage &&
  drop.kind !== "folder" &&
  !privateNote(drop)

export const canInvite = (drop: DropRow) => canManageInvitations(drop) && !isAttachment(drop)

const Grants = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(
    v.object({
      id: v.string(),
      role: v.picklist(["view", "comment"]),
      request: v.nullable(v.picklist(["pending", "accepted"])),
    }),
  ),
)

export type Invitations = v.InferOutput<typeof Grants>

export const invitations = sql`(
  SELECT json_group_array(json_object('id', i.recipient_id, 'role',
    CASE WHEN r.access_state = 'accepted' THEN 'comment' ELSE i.access_role END, 'request', r.access_state))
  FROM inbox_messages i
  LEFT JOIN inbox_messages r ON r.drop_id = i.drop_id AND r.sender_id = i.recipient_id
    AND r.recipient_id = i.sender_id AND r.kind = 'comment_request' AND r.access_state IN ('pending', 'accepted')
  WHERE i.drop_id = drops.id AND i.sender_id = drops.owner_id AND i.kind = 'invitation' AND i.access_state = 'accepted'
)`.mapWith((value) => v.parse(Grants, value))

export const invited = (userId: string) => sql`EXISTS (
  SELECT 1 FROM inbox_messages i WHERE i.drop_id = drops.id AND i.sender_id = drops.owner_id
    AND i.recipient_id = ${userId} AND i.kind = 'invitation' AND i.access_state = 'accepted'
)`

export function invitationFor(drop: DropRow, userId: string) {
  if (!canManageInvitations(drop)) return undefined
  let grant: Invitations[number] | undefined
  for (const person of drop.invitations ?? []) {
    if (person.id !== userId) continue
    if (person.role === "comment") return person
    grant ??= person
  }
  return grant
}
