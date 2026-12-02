import { linkedDropId } from "#shared/links"
import type { DropSummary } from "#shared/types"
import type { H3Event } from "h3"
import { openCounts, openThreadsFor } from "./comments"
import { type DropRow, findDrops, listFolder, permissions } from "./drops"
import type { Identity } from "./identity"

export const FOLDER_COMMENTS = 50

export interface FolderComment {
  id: string
  n: number
  drop: { id: string; title: string; linked?: true }
  author: { name: string; image: string | null }
  body: string
  createdAt: number
  resolved: false
}

export async function folderComments(folder: DropRow, who: Identity | null, event: H3Event) {
  const children = await listFolder(folder, event, { who })
  const targetOf = (child: DropSummary) =>
    child.kind === "link" && child.href ? linkedDropId(child.href, event.url.origin) : null
  const linkedIds = [...new Set(children.flatMap((child) => targetOf(child) ?? []))]
  const found = await findDrops(linkedIds, event)
  const sources = new Map<string, { id: string; title: string; kind: DropRow["kind"]; linked?: true }>()
  for (const child of children) {
    if (child.kind === "folder") continue
    const target = targetOf(child)
    if (!target) {
      if (child.kind !== "link") sources.set(child.id, { id: child.id, title: child.title, kind: child.kind })
      continue
    }
    const drop = found.get(target)
    if (drop && !drop.expired && !drop.trashedAt && permissions(drop, who).view)
      sources.set(drop.id, { id: drop.id, title: drop.title, kind: drop.kind, linked: true })
  }
  const counts = await openCounts([...sources.keys()])
  const lists = await Promise.all(
    [...sources.values()]
      .filter((source) => counts.has(source.id))
      .map(async (source) =>
        (await openThreadsFor(source)).map((thread) => ({
          id: thread.id,
          n: thread.n,
          drop: { id: source.id, title: source.title, ...(source.linked ? { linked: true as const } : {}) },
          author: { name: thread.author.name ?? "Guest", image: thread.author.image ?? null },
          body: thread.messages[0]?.body ?? "",
          createdAt: thread.createdAt,
          resolved: false as const,
        })),
      ),
  )
  return {
    comments: lists
      .flat()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, FOLDER_COMMENTS) satisfies FolderComment[],
  }
}
