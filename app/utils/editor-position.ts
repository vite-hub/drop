import type { Node } from "@tiptap/pm/model"
import type { EditPoint } from "#shared/frame-messages"

const containers: Record<string, string> = {
  tableCell: "td",
  tableHeader: "th",
  listItem: "li",
  taskItem: "li",
  blockquote: "blockquote",
}

function blockKind(doc: Node, node: Node, pos: number) {
  const tag =
    node.type.name === "paragraph"
      ? "p"
      : node.type.name === "heading"
        ? `h${node.attrs.level}`
        : node.type.name === "codeBlock"
          ? "pre"
          : node.type.name
  const resolved = doc.resolve(pos)
  for (let depth = resolved.depth; depth > 0; depth--) {
    const container = containers[resolved.node(depth).type.name]
    if (container) return `${container}/${tag}`
  }
  return tag
}

export function editorPosition(doc: Node, point: EditPoint, published: Node | undefined) {
  if (!published || !doc.eq(published)) return
  const target = point.blocks[point.index]
  if (!target || point.offset > target[1].length) return
  let index = 0
  let ordered = true
  let occurrences = 0
  let position: number | undefined
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    const current = index++
    const block = point.blocks[current]
    const kind = blockKind(doc, node, pos)
    let text = ""
    for (let childIndex = 0; childIndex < node.childCount; childIndex++) {
      const child = node.child(childIndex)
      if (child.isText) text += child.text
      else if (child.type.name === "hardBreak") text += "\n"
      else {
        ordered = false
        return false
      }
    }
    if (!block || kind !== block[0] || text !== block[1]) ordered = false
    if (text === target[1]) {
      occurrences++
      if (kind === target[0] && (occurrences === 1 || current === point.index)) position = pos + 1 + point.offset
    }
    return false
  })
  if (ordered && index === point.blocks.length) return position
  if (!target[1].trim() || occurrences !== 1) return
  if (point.blocks.some(([, text], i) => i !== point.index && text === target[1])) return
  return position
}
