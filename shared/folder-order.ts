import type { DropKind, DropSummary } from "./types"

type Listed = Pick<DropSummary, "id" | "placedAt" | "domain">
type Placed = Pick<DropSummary, "id" | "placedAt">

/** Where a drop goes among the others in its folder. */
export type Position = "top" | "bottom" | { before: string } | { after: string }

/** The gap between two places a folder leaves when it writes a whole order. */
const STEP = 1000

const newestPlace = (left: Placed, right: Placed) =>
  right.placedAt - left.placedAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

export function folderGroups<T extends Listed>(items: T[], role?: DropSummary["role"]) {
  const newest = [...items].sort(newestPlace)
  if (role !== "notes-folder") return [{ domain: "", items: newest }]
  const byDomain = new Map<string, T[]>()
  for (const item of newest) {
    const domain = item.domain ?? ""
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), item])
  }
  return [...byDomain]
    .map(([domain, list]) => ({ domain, items: list }))
    .sort((left, right) => Number(Boolean(left.domain)) - Number(Boolean(right.domain)))
}

export const folderOrder = <T extends Listed>(items: T[], role?: DropSummary["role"]) =>
  folderGroups(items, role).flatMap((group) => group.items)

/**
 * The places that put `id` where `position` says among its folder's `siblings`, which may include `id` itself.
 * One place when a time fits there; every row of the folder when the gap is used up. Undefined when the position
 * names a drop that isn't a sibling.
 */
export function placeInFolder(siblings: Placed[], id: string, position: Position, now: number) {
  const rest = siblings.filter((item) => item.id !== id).sort(newestPlace)
  const beside = typeof position === "object" ? ("before" in position ? position.before : position.after) : null
  const next = beside === null ? -1 : rest.findIndex((item) => item.id === beside)
  if (beside !== null && next === -1) return undefined
  const at = position === "top" ? 0 : position === "bottom" ? rest.length : "before" in position ? next : next + 1
  const above = rest[at - 1]
  const below = rest[at]
  const placedAt = !above
    ? below
      ? Math.max(now, below.placedAt + 1)
      : now
    : !below
      ? above.placedAt - STEP
      : Math.floor((above.placedAt + below.placedAt) / 2)
  if (!above || !below || placedAt > below.placedAt) return new Map([[id, placedAt]])
  const spread = [...rest.slice(0, at), { id }, ...rest.slice(at)]
  return new Map(spread.map((item, index) => [item.id, now - index * STEP]))
}

/** The places that put `ids` first, in that order, above the rest of `siblings`, which keep theirs. */
export function arrangeFolder(siblings: Placed[], ids: string[], now: number) {
  const named = new Set(ids)
  const top = siblings.filter((item) => !named.has(item.id)).sort(newestPlace)[0]
  const first = top ? Math.max(now, top.placedAt + ids.length * STEP) : now
  return new Map(ids.map((id, index) => [id, first - index * STEP]))
}

export const reviewedInFolder = (kind: DropKind) => kind !== "folder" && kind !== "link"
