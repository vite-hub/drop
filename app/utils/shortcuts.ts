export type DropShortcut =
  | "always"
  | "signedIn"
  | "inbox"
  | "comments"
  | "area"
  | "mark"
  | "chat"
  | "mention"
  | "details"
  | "panelDetails"
  | "more"
  | "width"
  | "rulers"
  | "measure"
  | "xray"
  | "rearrange"
  | "draft"
  | "markdown"
  | "download"
  | "folder"
  | "folderList"
  | "zen"
  | "editing"

interface Shortcut {
  keys: string[]
  label: string
  where?: string
  on?: DropShortcut
}
export interface ShortcutGroup {
  title: string
  where: string
  shortcuts: Shortcut[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "General",
    where: "Any page",
    shortcuts: [
      { keys: ["?"], label: "Show or hide this list", on: "always" },
      { keys: ["meta", "k"], label: "Search and commands", where: "Any page, signed in", on: "signedIn" },
      { keys: ["meta", "b"], label: "Hide or show the sidebar", where: "Outside Docs, signed in", on: "signedIn" },
      { keys: ["/"], label: "Search the Drops page", where: "The Drops page" },
      { keys: ["escape"], label: "Close what is open", on: "always" },
    ],
  },
  {
    title: "Inbox",
    where: "The Inbox",
    shortcuts: [
      { keys: ["j"], label: "Next item", on: "inbox" },
      { keys: ["k"], label: "Previous item", on: "inbox" },
    ],
  },
  {
    title: "Chat",
    where: "A drop you can comment on",
    shortcuts: [
      { keys: ["c"], label: "Comment, or quote the selected text", on: "comments" },
      { keys: ["r"], label: "Comment on an area", on: "area" },
      { keys: ["b"], label: "Draw on the page", on: "mark" },
      { keys: ["@"], label: "Mention someone", where: "The message box, signed in", on: "mention" },
      { keys: ["enter"], label: "Send", where: "The message box", on: "chat" },
    ],
  },
  {
    title: "Page",
    where: "A drop's page",
    shortcuts: [
      { keys: ["h"], label: "Activity", on: "details" },
      { keys: ["i"], label: "Details", where: "A drop in the Inbox", on: "panelDetails" },
      { keys: ["i"], label: "More menu", where: "Outside the Inbox", on: "more" },
      { keys: ["d"], label: "Human only", where: "A Markdown doc you can edit", on: "draft" },
      { keys: ["w"], label: "Text width", where: "A Markdown doc", on: "width" },
      { keys: ["u"], label: "Rulers and guides", on: "rulers" },
      { keys: ["s"], label: "Measure", where: "An HTML page", on: "measure" },
      { keys: ["m"], label: "Design mode", where: "An HTML page", on: "rearrange" },
      { keys: ["x"], label: "X-ray", where: "An HTML page", on: "xray" },
      { keys: ["m"], label: "Copy as Markdown", where: "A Markdown doc", on: "markdown" },
      { keys: ["l"], label: "Copy the link", on: "always" },
      { keys: ["Shift+D"], label: "Download original", where: "A drop with a file", on: "download" },
      { keys: ["j"], label: "Next drop in the folder", where: "A drop in a folder", on: "folder" },
      { keys: ["k"], label: "Previous drop in the folder", where: "A drop in a folder", on: "folder" },
      { keys: ["["], label: "Show the folder's drops", where: "When folder tabs are hidden", on: "folderList" },
      { keys: ["z"], label: "Zen mode", on: "zen" },
      { keys: ["meta", "s"], label: "Save now", where: "The live editor", on: "editing" },
    ],
  },
  {
    title: "In a folder",
    where: "A folder's page",
    shortcuts: [
      { keys: ["/"], label: "Search this folder" },
      { keys: ["arrowdown"], label: "Preview the next drop, or the previous one with ↑", where: "A wide window" },
      { keys: ["enter"], label: "Open the drop picked" },
      { keys: ["F2"], label: "Rename the drop picked", where: "A drop you manage" },
      { keys: ["escape"], label: "Close the preview" },
    ],
  },
  {
    title: "In the sidebar",
    where: "A drop in the tree",
    shortcuts: [
      {
        keys: ["F2"],
        label: "Rename the drop in place. Enter saves and Escape keeps the name",
        where: "A drop you manage",
      },
    ],
  },
]

export function effectivePillKeys(
  actions: { id: string; item: { kbds?: string[] } }[],
  id: string,
  fallback: boolean,
  owners = new Map<string, string>(),
) {
  const action = actions.find((entry) => entry.id === id)
  const key = action?.item.kbds?.[0]
  if (key && owners.has(key) && owners.get(key) !== id) return false
  return action ? action.item.kbds : fallback
}

export function dropShortcuts(
  works: Record<DropShortcut, string[] | boolean | undefined>,
  taken: string[] = [],
  custom: Shortcut[] = [],
) {
  const reserved = new Set(taken.map((key) => key.toUpperCase()))
  const groups = SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: group.shortcuts.flatMap((shortcut) => {
      const keys = shortcut.on && works[shortcut.on]
      if (Array.isArray(keys)) return [{ ...shortcut, keys }]
      return keys && !(shortcut.keys.length === 1 && reserved.has(shortcut.keys[0]!.toUpperCase())) ? [shortcut] : []
    }),
  })).filter((group) => group.shortcuts.length)
  const extra = custom.filter(
    ({ keys }) =>
      !groups.some((group) => group.shortcuts.some((item) => item.keys.length === 1 && item.keys[0] === keys[0])),
  )
  if (extra.length) groups.push({ title: "Custom shortcuts", where: "This drop", shortcuts: extra })
  return groups
}

export const KEY_LABELS = new Map([
  ["meta", "⌘"],
  ["escape", "Esc"],
  ["arrowdown", "↓"],
  ["enter", "Enter"],
])
