import { escapeUTF8 as escapeHtml } from "entities"
import type { DropDecision } from "#shared/types"

const BLOCK =
  /<div class="drop-doc-poll" data-drop-poll="([^"]*)"( data-trailing)?>[\s\S]*?<\/div><!--\/drop-doc-poll-->/g
const CHEVRON =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>'
const GAP = /^(?:\s|<(style|script)\b[^>]*>(?:(?!<\/\1>)[\s\S])*<\/\1>)*$/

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
        return (
          `<button type="button" data-question="${escapeHtml(id)}">` +
          `<span class="drop-question-n">Question ${at + 1}</span>` +
          `<span class="drop-question-text">${escapeHtml(decisions[at]!.question)}</span>` +
          `<span class="drop-question-go" aria-hidden="true">Answer${CHEVRON}</span></button>`
        )
      })
      return `<nav class="drop-questions" aria-label="Questions">${questionButtons.join("")}</nav>${part.after}`
    })
    .join("")
}
