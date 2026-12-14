import type { Node } from "@tiptap/pm/model"
import type { EditPoint } from "#shared/frame-messages"

const containers: Record<string, string> = {
  tableCell: "td",
  tableHeader: "th",
  listItem: "li",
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

export function editorPosition(doc: Node, point: EditPoint) {
  const target = point.blocks[point.index]
  if (!target || point.offset > target[1].length) return
  let index = 0
  let matches = true
  let position: number | undefined
  doc.descendants((node, pos) => {
    if (!matches) return false
    if (!node.isTextblock) return
    const block = point.blocks[index]
    if (!block || block[0] !== blockKind(doc, node, pos)) {
      matches = false
      return false
    }
    let text = ""
    for (let childIndex = 0; childIndex < node.childCount; childIndex++) {
      const child = node.child(childIndex)
      if (child.isText) text += child.text
      else if (child.type.name === "hardBreak") text += "\n"
      else {
        matches = false
        return false
      }
    }
    matches = text === block[1]
    if (matches && index === point.index) position = pos + 1 + point.offset
    index++
    return false
  })
  return matches && index === point.blocks.length ? position : undefined
}
