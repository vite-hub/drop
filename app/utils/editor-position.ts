import type { Node } from "@tiptap/pm/model"
import type { EditPoint } from "#shared/frame-messages"

// Reader and draft may differ. Only replay keystrokes when the same occurrence
// still exists and every inline character maps to a single document position.
export function editorPosition(doc: Node, point: EditPoint) {
  if (point.offset > point.text.length) return
  let count = 0
  let position: number | undefined
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    let text = ""
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (child.isText) text += child.text
      else if (child.type.name === "hardBreak") text += "\n"
      else return false
    }
    if (text === point.text && count++ === point.nth) position = pos + 1 + point.offset
    return false
  })
  return count === point.count ? position : undefined
}
