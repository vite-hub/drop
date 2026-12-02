import type { DropKind, DropSummary } from "./types"

type Listed = Pick<DropSummary, "id" | "updatedAt" | "domain">

export function folderGroups<T extends Listed>(items: T[], role?: DropSummary["role"]) {
  const newest = [...items].sort(
    (left, right) => right.updatedAt - left.updatedAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  )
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

export const reviewedInFolder = (kind: DropKind) => kind !== "folder" && kind !== "link"
