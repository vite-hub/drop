import { escapeUTF8 as escapeHtml } from "entities"
import type { DropDecision } from "#shared/types"

const BLOCK =
  /<div class="drop-doc-poll" data-drop-poll="([^"]*)"( data-trailing)?>[\s\S]*?<\/div><!--\/drop-doc-poll-->/g
// Between two polls there is only space, or the styles and script a block writes after the first of its kind.
const GAP = /^(?:\s|<style[^>]*>[^<]*<\/style>|<script[^>]*>[\s\S]*?<\/script>)*$/

const unescape = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) =>
    name === "amp" ? "&" : name === "lt" ? "<" : name === "gt" ? ">" : name === "quot" ? '"' : "'",
  )

/**
 * Takes a doc's questions out of its page, since readers answer them in the questions pill. A question at the end of
 * the doc goes; one in the middle leaves a row of buttons, "Question 2 · Question 3", that open the pill on it. A poll
 * that isn't one of the questions, as on a doc published before its polls were, stays a vote in the page.
 */
export function placeQuestions(html: string, decisions: readonly DropDecision[]): string {
  const index = new Map(decisions.map((decision, at) => [decision.id, at]))
  type Run = { ids: string[]; after: string }
  const parts: (string | Run)[] = []
  let last = 0
  for (const match of html.matchAll(BLOCK)) {
    const id = unescape(match[1]!)
    if (!index.has(id)) continue
    const between = html.slice(last, match.index)
    const previous = parts.at(-1)
    if (typeof previous === "object" && GAP.test(between)) previous.after += between
    else parts.push(between, { ids: [], after: "" })
    if (!match[2]) (parts.at(-1) as Run).ids.push(id)
    last = match.index + match[0].length
  }
  if (!last) return html
  parts.push(html.slice(last))
  return parts
    .map((part) => {
      if (typeof part === "string") return part
      if (!part.ids.length) return part.after
      const buttons = part.ids.map((id) => {
        const at = index.get(id)!
        return `<button type="button" data-question="${escapeHtml(id)}" title="${escapeHtml(decisions[at]!.question)}">Question ${at + 1}</button>`
      })
      return `<nav class="drop-questions" aria-label="Questions">${buttons.join("")}</nav>${part.after}`
    })
    .join("")
}
