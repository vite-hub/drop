import { type H3Event, HTTPError } from "vite-hub/server"
import { reviewedInFolder } from "#shared/folder-order"
import { isAttachment } from "./nodes"
import { type DropRow, permissions, setApproval } from "./drops"
import type { Identity } from "./identity"
import { noticeApproval } from "./presence"

export async function changeApproval(event: H3Event, drop: DropRow, who: Identity, approved: boolean) {
  approvable(drop, who)
  const approval = await setApproval(drop, who, approved)
  await noticeApproval(event, drop)
  return { approval }
}

function approvable(drop: DropRow, who: Identity) {
  if (who.actorKind !== "browser")
    throw new HTTPError({ status: 403, statusText: "Only people can approve a drop, not agents." })
  if (!reviewedInFolder(drop.kind) || isAttachment(drop) || drop.trashedAt)
    throw new HTTPError({ status: 400, statusText: "This drop can't be approved." })
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 403, statusText: "Only people who can comment on this drop can approve it." })
}
