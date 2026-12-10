/** What the review pill holds besides Comments: which actions show in the bar, with or without their name, and the
 * order of all of them, which the ⋯ menu keeps for the rest. Per browser, like the other viewer preferences. */
export type PillLayout = { order: string[]; bar: string[]; named: string[] }

/** The More menu's actions in its own order. Width and Lifetime open a submenu, so they stay in ⋯. */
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
  "zen",
  "list",
]
export const MENU_ONLY = ["width", "lifetime"]
export const PILL_DEFAULT: PillLayout = { order: PILL_ACTIONS, bar: ["share"], named: ["share"] }

/** Sorts actions by the saved order; one the order doesn't know yet takes its place in the menu's own order. */
export function arrangePill<T extends { id: string }>(actions: T[], order: readonly string[]) {
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : PILL_ACTIONS.indexOf(id))
  return [...actions].sort((a, b) => rank(a.id) - rank(b.id))
}

/** The saved order after `shown`, the actions this drop has, were reordered: the others keep their slots. */
export function reorderPill(order: readonly string[], shown: readonly string[]) {
  const full = arrangePill(
    PILL_ACTIONS.map((id) => ({ id })),
    order,
  ).map((action) => action.id)
  const slots = full.flatMap((id, index) => (shown.includes(id) ? [index] : []))
  shown.forEach((id, index) => (full[slots[index]!] = id))
  return full
}
