import type { MarkdownDocument } from "comark"

export function releaseSections(nodes: MarkdownDocument["nodes"]) {
  const start = nodes.findIndex((node) => node[0] === "hr")
  const end = nodes.findLastIndex((node) => node[0] === "hr")
  if (start === end) return { lead: nodes, more: [], upgrade: [] }
  return { lead: nodes.slice(0, start), more: nodes.slice(start + 1, end), upgrade: nodes.slice(end + 1) }
}
