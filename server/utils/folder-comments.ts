import { writtenBy } from "#shared/agents"
import { linkedDropTarget } from "#shared/links"
import type { DropSummary } from "#shared/types"
import type { H3Event } from "vite-hub/server"
import { agentOf, openThreadsForDrops } from "./comments"
import { type DropRow, findDropAt, findDrops, listFolder, permissions, toSummary } from "./drops"
import type { Identity } from "./identity"

const FOLDER_COMMENTS = 50

interface FolderComment {
  id: string
  n: number
  drop: { id: string; title: string; link: string; slug: string; version?: number; linked?: true }
  author: { name: string; image: string | null }
  body: string
  createdAt: number
  resolved: false
}

export async function folderComments(folder: DropRow, who: Identity | null, event: H3Event) {
  const children = await listFolder(folder, event, { who, appPaths: false })
  const targetOf = (child: DropSummary) =>
    child.kind === "link" && child.href ? linkedDropTarget(child.href, event.url.origin) : null
  const found = await findDrops(
    [
      ...new Set(
        children.flatMap((child) => {
          const target = targetOf(child)
          return child.kind === "folder" ? [] : target ? [child.id, target.id] : [child.id]
        }),
      ),
    ],
    event,
  )
  const open = (drop: DropRow | undefined) =>
    drop && !drop.expired && !drop.trashedAt && permissions(drop, who).view ? drop : undefined
  const candidates = await Promise.all(
    children.map(async (child) => {
      if (child.kind === "folder") return
      const row = open(found.get(child.id))
      if (!row) return
      const target = targetOf(child)
      if (!target) return child.kind !== "link" ? { row } : undefined
      const head = open(found.get(target.id))
      if (!head) return
      const version = target.version
      const shown =
        version !== undefined && version !== head.version
          ? open((await findDropAt(target.id, version, event)) ?? undefined)
          : head
      if (shown) return { row: shown, version, linked: true as const }
    }),
  )
  const sources = new Map<string, { row: DropRow; version?: number; linked?: true }>()
  for (const source of candidates) {
    if (!source) continue
    const existing = sources.get(source.row.id)
    if (!existing || (source.version ?? Infinity) > (existing.version ?? Infinity) || !source.linked)
      sources.set(source.row.id, source)
  }
  const threads = await openThreadsForDrops([...sources.values()], FOLDER_COMMENTS)
  const summaries = new Map<string, ReturnType<typeof toSummary>>()
  return {
    comments: threads.map((thread) => {
      const source = sources.get(thread.dropId)!
      let summary = summaries.get(thread.dropId)
      if (!summary) {
        summary = toSummary(source.row)
        summaries.set(thread.dropId, summary)
      }
      const agent = agentOf(thread.actor)
      return {
        id: thread.id,
        n: thread.n,
        drop: {
          id: summary.id,
          title: summary.title,
          link: summary.link,
          slug: summary.slug,
          ...(source.version !== undefined ? { version: source.version } : {}),
          ...(source.linked ? { linked: source.linked } : {}),
        },
        author: {
          name: writtenBy({ authorName: thread.author.name ?? "Guest", agent }),
          image: agent ? agent.image : (thread.author.image ?? null),
        },
        body: thread.body,
        createdAt: thread.createdAt,
        resolved: false as const,
      }
    }) satisfies FolderComment[],
  }
}
