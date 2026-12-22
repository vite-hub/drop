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
      { keys: ["meta", "k"], label: "Search, act on the drop open, or make a new one" },
      { keys: ["meta", "b"], label: "Hide or show the sidebar", where: "Outside Docs, signed in" },
      { keys: ["/"], label: "Search the Drops page", where: "The Drops page" },
    ],
  },
  {
    title: "In a drop",
    where: "A drop's page",
    shortcuts: [
      { keys: ["c"], label: "Open the comments" },
      { keys: ["h"], label: "Open the activity" },
      { keys: ["i"], label: "Open the details", where: "A drop you manage" },
      { keys: ["r"], label: "Comment on an area" },
      { keys: ["e"], label: "Focus the text", where: "An editable Markdown doc" },
      { keys: ["l"], label: "Copy the link" },
      { keys: ["j"], label: "Go to the folder's next task, or the previous one with K", where: "A drop in a folder" },
      { keys: ["["], label: "Show the folder's tasks", where: "A drop in a folder" },
      { keys: ["m"], label: "Copy as Markdown", where: "A Markdown doc" },
      { keys: ["w"], label: "Switch the text width: readable, wide, or widest", where: "A Markdown doc" },
      { keys: ["z"], label: "Zen mode: hide the outline and the doc's header, and fold the review pill to a handle" },
      { keys: ["escape"], label: "Close a comment, leave area mode, go back from a version, or leave zen mode" },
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
  {
    title: "In the app",
    where: "The installed app's window",
    shortcuts: [
      { keys: ["meta", "t"], label: "Open a new tab" },
      { keys: ["meta", "w"], label: "Close the tab" },
      { keys: ["ctrl", "tab"], label: "Go to the next tab, or the previous one with Shift" },
    ],
  },
  {
    title: "Editing",
    where: "The live editor",
    shortcuts: [{ keys: ["meta", "s"], label: "Save now" }],
  },
]

export const KEY_LABELS = new Map([
  ["meta", "⌘"],
  ["escape", "Esc"],
  ["arrowdown", "↓"],
  ["enter", "Enter"],
])
