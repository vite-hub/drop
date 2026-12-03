import { escapeUTF8 as escapeHtml } from "entities"
import type { DropDecision } from "#shared/types"

const BLOCK =
  /<div class="drop-doc-poll" data-drop-poll="([^"]*)"( data-trailing)?>[\s\S]*?<\/div><!--\/drop-doc-poll-->/g
const GAP = /^(?:\s|<style[^>]*>[\s\S]*?<\/style>|<script[^>]*>[\s\S]*?<\/script>)*$/

const unescape = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) =>
    name === "amp" ? "&" : name === "lt" ? "<" : name === "gt" ? ">" : name === "quot" ? '"' : "'",
  )

export function placeQuestions(html: string, decisions: readonly DropDecision[], buttons = true): string {
  const index = new Map(decisions.map((decision, at) => [decision.id, at]))
  type Run = { ids: string[]; after: string }
  const parts: (string | Run)[] = []
  let last = 0
  for (const match of html.matchAll(BLOCK)) {
    const id = unescape(match[1]!)
    if (!index.has(id)) continue
    const between = html.slice(last, match.index)
    let run = parts.at(-1)
    if (typeof run === "object" && GAP.test(between)) run.after += between
    else parts.push(between, (run = { ids: [], after: "" }))
    if (buttons && !match[2]) run.ids.push(id)
    last = match.index + match[0].length
  }
  if (!last) return html
  parts.push(html.slice(last))
  return parts
    .map((part) => {
      if (typeof part === "string") return part
      if (!part.ids.length) return part.after
      const questionButtons = part.ids.map((id) => {
        const at = index.get(id)!
        return `<button type="button" data-question="${escapeHtml(id)}" title="${escapeHtml(decisions[at]!.question)}">Question ${at + 1}</button>`
      })
      return `<nav class="drop-questions" aria-label="Questions">${questionButtons.join("")}</nav>${part.after}`
    })
    .join("")
}
