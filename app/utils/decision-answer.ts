import type { DropDecision, DropPick } from "#shared/types"

export type DecisionAnswer = { options: number[]; text?: string }

const answer = (options: number[], text: string | undefined): DecisionAnswer | null =>
  options.length || text ? { options, ...(text ? { text } : {}) } : null

export function toggleOption(decision: DropDecision, pick: DropPick | null, option: number) {
  const chosen = pick?.choices.some((choice) => choice.option === option) ?? false
  if (!decision.multiple) return chosen ? null : { options: [option] }
  const options = (pick?.choices ?? []).map((choice) => choice.option).filter((other) => other !== option)
  return answer(chosen ? options : [...options, option], pick?.text)
}

export function writeAnswer(decision: DropDecision, pick: DropPick | null, text: string) {
  const options = decision.multiple ? (pick?.choices ?? []).map((choice) => choice.option) : []
  return answer(options, text.trim() || undefined)
}

export function pickFrom(
  decision: DropDecision,
  index: number,
  value: DecisionAnswer,
  version: number,
  by: string | null,
): DropPick {
  return {
    index,
    choices: value.options.map((option) => ({ option, title: decision.options[option]!.title })),
    ...(value.text ? { text: value.text } : {}),
    question: decision.question,
    version,
    at: Date.now(),
    by,
  }
}
