import type { EditorItem } from "@vite-hub/ui/editor/core"

export const SELECTION_BAR = "selectionBar"

export type EditorTool = EditorItem & { icon: string; tooltip: { text: string; kbds?: string[] } }

const tool = (item: EditorItem, icon: string, text: string, ...kbds: string[]): EditorTool => ({
  ...item,
  icon: `i-mingcute-${icon}-line`,
  tooltip: { text, kbds: ["meta", ...kbds] },
})
const heading = (level: 1 | 2 | 3) =>
  tool({ kind: "heading", level }, `heading-${level}`, `Heading ${level}`, "alt", String(level))

export const EDITOR_TOOLS: EditorTool[][] = [
  [
    tool({ kind: "mark", mark: "bold" }, "bold", "Bold", "b"),
    tool({ kind: "mark", mark: "italic" }, "italic", "Italic", "i"),
    tool({ kind: "mark", mark: "strike" }, "strikethrough", "Strikethrough", "shift", "s"),
    tool({ kind: "mark", mark: "code" }, "code", "Code", "e"),
    { kind: "link", icon: "i-mingcute-link-line", tooltip: { text: "Link" } },
  ],
  [heading(1), heading(2), heading(3)],
  [
    tool({ kind: "bulletList" }, "list-check", "Bulleted list", "shift", "8"),
    tool({ kind: "orderedList" }, "list-ordered", "Numbered list", "shift", "7"),
    tool({ kind: "blockquote" }, "blockquote", "Quote", "shift", "b"),
  ],
]
