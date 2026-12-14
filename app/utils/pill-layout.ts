export type PillLayout = { order: string[]; bar: string[]; named: string[]; shortcuts?: Record<string, string> }

export const PILL_ACTIONS = [
  "comments",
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
  "done",
]
export const MENU_ONLY = ["width", "lifetime"]
export const PILL_DEFAULT: PillLayout = {
  order: PILL_ACTIONS,
  bar: ["comments", "share", "draft", "done"],
  named: ["comments", "share", "draft", "done"],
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

const includeDraft = (ids: string[]) => (ids.includes("draft") ? ids : [...ids, "draft"])

function includeDraftDefaults(layout: PillLayout): PillLayout {
  if (layout.order.includes("draft")) return layout
  return {
    ...layout,
    order: includeDraft(layout.order),
    bar: includeDraft(layout.bar),
    named: includeDraft(layout.named),
  }
}

export function currentPill(saved: PillLayout): PillLayout {
  const layout = includeDraftDefaults(saved)
  if (layout.order.includes("comments")) return layout
  return {
    ...layout,
    order: ["comments", ...layout.order, "done"],
    bar: ["comments", ...layout.bar, "done"],
    named: ["comments", ...layout.named, "done"],
  }
}

export function pillShortcut(event: Pick<KeyboardEvent, "key" | "shiftKey">) {
  return /^[a-z]$/i.test(event.key) ? (event.shiftKey ? "Shift+" : "") + event.key.toUpperCase() : undefined
}
