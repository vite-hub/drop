import { escapeUTF8 as escapeHtml } from "entities"
import type { DropDecision } from "#shared/types"
import { MAX_ANSWER_TEXT } from "#shared/schemas"

const BLOCK =
  /<div class="drop-doc-poll" data-drop-poll="([^"]*)"( data-trailing)?>[\s\S]*?<\/div><!--\/drop-doc-poll-->/g
const CHEVRON =
  '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 5 5 5-5"/></svg>'
const GAP = /^(?:\s|<(style|script)\b[^>]*>(?:(?!<\/\1>)[\s\S])*<\/\1>)*$/

const unescape = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) =>
    name === "amp" ? "&" : name === "lt" ? "<" : name === "gt" ? ">" : name === "quot" ? '"' : "'",
  )

export function placeQuestions(html: string, decisions: readonly DropDecision[], buttons = true): string {
  const index = new Map(decisions.map((decision, at) => [decision.id, at]))
  const fields = new Map<string, string>()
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
    if (buttons && !match[2]) {
      run.ids.push(id)
      const decision = decisions[index.get(id)!]!
      const options = /<fieldset class="cqz-options"[^>]*>([\s\S]*?)<\/fieldset>/.exec(match[0])
      if (
        !decision.multiple &&
        options &&
        options[1]!.split('class="cqz-input"').length === (decision.options?.length ?? 0) + 1
      )
        fields.set(id, options[0].replace(/ aria-labelledby="[^"]*"/, "").replaceAll(" data-key=", " data-option-key="))
    }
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
        const options = fields.get(id)
        const prompt = "drop-prompt-" + at
        const panel = "drop-options-" + at
        const control = options ? ` id="${prompt}" aria-controls="${panel}" aria-expanded="false"` : ""
        return (
          `<button type="button" data-question="${escapeHtml(id)}"${control}>` +
          `<span class="drop-question-n">Question ${at + 1}</span>` +
          `<span class="drop-question-text">${escapeHtml(decisions[at]!.question)}</span>` +
          `<span class="drop-question-go" aria-hidden="true">${CHEVRON}</span></button>` +
          (options
            ? `<div class="drop-options" id="${panel}" inert><div class="cqz" data-quiz-kind="poll">` +
              options.replace("<fieldset ", `<fieldset aria-labelledby="${prompt}" `) +
              `<textarea class="cqz-textarea" maxlength="${MAX_ANSWER_TEXT}" rows="2" placeholder="Write your own answer" aria-label="Write your own answer"></textarea>` +
              '<button type="button" class="cqz-button" data-variant="default" disabled>Submit answer</button></div></div>' +
              '<span class="drop-recap"></span>'
            : "")
        )
      })
      return `<nav class="drop-questions" aria-label="Questions">${questionButtons.join("")}</nav>${part.after}`
    })
    .join("")
}
