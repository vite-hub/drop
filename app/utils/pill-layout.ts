export type PillLayout = { order: string[]; bar: string[]; named: string[]; shortcuts?: Record<string, string> }

const ORIGINAL_ACTIONS = [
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
  "rearrange",
  "xray",
  "device",
  "edit",
  "draft",
  "zen",
  "list",
  "agent",
  "done",
]
export const PILL_ACTIONS = [
  "copy-prompt",
  "comments",
  "agent",
  ...ORIGINAL_ACTIONS.filter((id) => id !== "agent" && id !== "comments"),
]
export const MENU_ONLY = ["width", "lifetime"]
export const MENU_TOOLS = new Set(["mark", "rulers", "zen"])
const IN_DETAILS = new Set(["share", "details", "pin", "move", "width", "lifetime", "link", "open", "list", "trash"])
export function showDetailRow(action: string, menuOffered: boolean) {
  return !IN_DETAILS.has(action) && !(menuOffered && MENU_TOOLS.has(action))
}
export const OWN_MENU =
  "a[href], input, textarea, select, [contenteditable]:not([contenteditable='false']), video, audio"
export const PILL_DEFAULT: PillLayout = {
  order: PILL_ACTIONS,
  bar: ["copy-prompt", "comments", "share", "done"],
  named: ["comments", "share", "done"],
}

export const INBOX_PILL_DEFAULT: PillLayout = {
  ...PILL_DEFAULT,
  order: [...PILL_ACTIONS.filter((id) => id !== "agent"), "agent"],
  bar: ["comments", "done", "agent"],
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

const DRAFT_DEFAULT_BAR = "comments,share,draft,done"
const withoutDraft = (ids: string[]) => ids.filter((id) => id !== "draft")

function dropDraftDefault(layout: PillLayout): PillLayout {
  if (
    layout.bar.join() !== DRAFT_DEFAULT_BAR ||
    layout.named.join() !== DRAFT_DEFAULT_BAR ||
    ![ORIGINAL_ACTIONS.join(), PILL_ACTIONS.slice(1).join()].includes(layout.order.join()) ||
    Object.keys(layout.shortcuts ?? {}).length
  )
    return layout
  return { ...layout, bar: withoutDraft(layout.bar), named: withoutDraft(layout.named) }
}

const SIDEBAR_DEFAULT_BAR = "comments,agent,share,done"

function dropSidebarDefault(layout: PillLayout): PillLayout {
  if (
    ![SIDEBAR_DEFAULT_BAR, `copy-prompt,${SIDEBAR_DEFAULT_BAR}`].includes(layout.bar.join()) ||
    layout.named.join() !== PILL_DEFAULT.named.join() ||
    Object.keys(layout.shortcuts ?? {}).length
  )
    return layout
  return { ...layout, bar: layout.bar.filter((id) => id !== "agent") }
}

export function currentPill(saved: PillLayout, inbox = false): PillLayout {
  let layout = dropSidebarDefault(dropDraftDefault(saved))
  if (
    inbox &&
    ((layout.order.join() === ["done", "copy-prompt", ...ORIGINAL_ACTIONS.slice(0, -1)].join() &&
      layout.bar.join() === "comments") ||
      (layout.order.join() === ["done", ...PILL_ACTIONS.filter((id) => id !== "done")].join() &&
        layout.bar.join() === "comments,agent"))
  )
    layout = { ...layout, order: INBOX_PILL_DEFAULT.order, bar: INBOX_PILL_DEFAULT.bar }
  if (
    layout.order.join() === ["copy-prompt", ...ORIGINAL_ACTIONS].join() &&
    layout.bar.join() === "copy-prompt,comments,share,agent,done"
  )
    layout = { ...layout, order: PILL_DEFAULT.order, bar: PILL_DEFAULT.bar }
  if (!layout.order.includes("comments"))
    layout = {
      ...layout,
      order: ["comments", ...layout.order, "done"],
      bar: ["comments", ...layout.bar, "done"],
      named: ["comments", ...layout.named, "done"],
    }
  if (layout.order.includes("copy-prompt")) return layout
  return {
    ...layout,
    order: layout.order.toSpliced(layout.order.indexOf("comments"), 0, "copy-prompt"),
    bar: inbox ? layout.bar : ["copy-prompt", ...layout.bar],
  }
}

export function pillShortcut(event: Pick<KeyboardEvent, "key" | "shiftKey">) {
  return /^[a-z]$/i.test(event.key) ? (event.shiftKey ? "Shift+" : "") + event.key.toUpperCase() : undefined
}
