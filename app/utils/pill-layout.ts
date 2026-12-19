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
export const PILL_ACTIONS = ["copy-prompt", ...ORIGINAL_ACTIONS]
export const MENU_ONLY = ["width", "lifetime"]
export const PILL_DEFAULT: PillLayout = {
  order: PILL_ACTIONS,
  bar: ["copy-prompt", "comments", "share", "agent", "done"],
  named: ["comments", "share", "done"],
}

export const INBOX_PILL_DEFAULT: PillLayout = {
  ...PILL_DEFAULT,
  order: ["done", ...PILL_ACTIONS.filter((id) => id !== "done")],
  bar: ["comments"],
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
    layout.order.join() !== ORIGINAL_ACTIONS.join() ||
    Object.keys(layout.shortcuts ?? {}).length
  )
    return layout
  return { ...layout, bar: withoutDraft(layout.bar), named: withoutDraft(layout.named) }
}

const CHAT_DEFAULT_BAR = "comments,share,done"

function addChatToDefault(layout: PillLayout): PillLayout {
  if (
    layout.bar.join() !== CHAT_DEFAULT_BAR ||
    layout.named.join() !== CHAT_DEFAULT_BAR ||
    Object.keys(layout.shortcuts ?? {}).length
  )
    return layout
  return { ...layout, bar: ["comments", "share", "agent", "done"] }
}

export function currentPill(saved: PillLayout, inbox = false): PillLayout {
  let layout = addChatToDefault(dropDraftDefault(saved))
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
