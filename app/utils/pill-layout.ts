export type PillLayout = { order: string[]; bar: string[]; named: string[] }

export const PILL_ACTIONS = [
  "share",
  "details",
  "download",
  "markdown",
  "window",
  "pin",
  "move",
  "lifetime",
  "width",
  "mark",
  "rulers",
  "measure",
  "xray",
  "device",
  "edit",
  "draft",
  "zen",
  "list",
]
export const MENU_ONLY = ["width", "lifetime"]
export const PILL_DEFAULT: PillLayout = { order: PILL_ACTIONS, bar: ["share", "draft"], named: ["share", "draft"] }

const includeDraft = (ids: string[]) => (ids.includes("draft") ? ids : [...ids, "draft"])

export function normalizePillLayout(layout: PillLayout): PillLayout {
  if (layout.order.includes("draft")) return layout
  return { order: reorderPill(layout.order, []), bar: includeDraft(layout.bar), named: includeDraft(layout.named) }
}

export function arrangePill<T extends { id: string }>(actions: T[], order: readonly string[]) {
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : PILL_ACTIONS.indexOf(id))
  return [...actions].sort((a, b) => rank(a.id) - rank(b.id))
}

export function reorderPill(order: readonly string[], shown: readonly string[]) {
  const full = arrangePill(
    PILL_ACTIONS.map((id) => ({ id })),
    order,
  ).map((action) => action.id)
  const slots = full.flatMap((id, index) => (shown.includes(id) ? [index] : []))
  shown.forEach((id, index) => (full[slots[index]!] = id))
  return full
}
