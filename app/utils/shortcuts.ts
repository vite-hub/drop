interface Shortcut {
  keys: string[]
  label: string
  where?: string
}

export const SHORTCUT_GROUPS: { title: string; where: string; shortcuts: Shortcut[] }[] = [
  {
    title: "General",
    where: "Any page, signed in",
    shortcuts: [
      { keys: ["?"], label: "Show keyboard shortcuts" },
      { keys: ["meta", "k"], label: "Open search and commands" },
      { keys: ["meta", "b"], label: "Toggle sidebar", where: "Outside Docs, signed in" },
      { keys: ["/"], label: "Search drops", where: "The Drops page" },
    ],
  },
  {
    title: "In a drop",
    where: "A drop's page",
    shortcuts: [
      { keys: ["c"], label: "Open comments" },
      { keys: ["h"], label: "Open activity" },
      { keys: ["i"], label: "Open details", where: "A drop you manage" },
      { keys: ["r"], label: "Comment on an area" },
      { keys: ["e"], label: "Focus text", where: "An editable Markdown doc" },
      { keys: ["l"], label: "Copy link" },
      { keys: ["j"], label: "Next or previous task in folder (J / K)", where: "A drop in a folder" },
      { keys: ["["], label: "Show folder tasks", where: "When folder tabs are hidden" },
      { keys: ["m"], label: "Copy as Markdown", where: "A Markdown doc" },
      { keys: ["w"], label: "Cycle text width", where: "A Markdown doc" },
      { keys: ["z"], label: "Toggle zen mode" },
      { keys: ["escape"], label: "Close overlay or exit mode" },
    ],
  },
  {
    title: "In a folder",
    where: "A folder's page",
    shortcuts: [
      { keys: ["/"], label: "Search this folder" },
      { keys: ["arrowdown"], label: "Preview next or previous drop (↓ / ↑)", where: "A wide window" },
      { keys: ["enter"], label: "Open selected drop" },
      { keys: ["F2"], label: "Rename selected drop", where: "A drop you manage" },
      { keys: ["escape"], label: "Close preview" },
    ],
  },
  {
    title: "In the sidebar",
    where: "A drop in the tree",
    shortcuts: [
      {
        keys: ["F2"],
        label: "Rename drop",
        where: "A drop you manage",
      },
    ],
  },
  {
    title: "Editing",
    where: "The live editor",
    shortcuts: [{ keys: ["meta", "s"], label: "Save" }],
  },
]

export const KEY_LABELS = new Map([
  ["meta", "⌘"],
  ["escape", "Esc"],
  ["arrowdown", "↓"],
  ["enter", "Enter"],
])
