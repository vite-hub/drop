import type { Node } from "@tiptap/pm/model"
import type { EditPoint } from "#shared/frame-messages"

export function editorPosition(doc: Node, point: EditPoint) {
  let nth = point.nth
  let position: number | undefined
  doc.descendants((node, pos) => {
    if (position !== undefined) return false
    if (!node.isTextblock || node.textContent !== point.text || nth-- > 0) return
    let remaining = point.offset
    node.descendants((child, inner) => {
      if (position !== undefined || !child.isText) return
      if (remaining <= child.nodeSize) position = pos + 1 + inner + remaining
      remaining -= child.nodeSize
    })
    position ??= pos + 1 + node.content.size
    return false
  })
  return position ?? "end"
}
