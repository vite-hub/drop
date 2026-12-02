import type { DropDecision, DropPick } from "#shared/types"

export type DecisionAnswer = { options: number[]; text?: string }

const answer = (options: number[], text: string | undefined): DecisionAnswer | null =>
  options.length || text ? { options, ...(text ? { text } : {}) } : null

const optionsOf = (pick: DropPick | null) =>
  (pick?.choices ?? []).map((choice) => choice.option).filter((option) => option >= 0)

export function toggleOption(decision: DropDecision, pick: DropPick | null, option: number) {
  const chosen = pick?.choices.some((choice) => choice.option === option) ?? false
  if (!decision.multiple) return chosen ? null : { options: [option] }
  const options = optionsOf(pick).filter((other) => other !== option)
  return answer(chosen ? options : [...options, option], pick?.text)
}

export function writeAnswer(decision: DropDecision, pick: DropPick | null, text: string) {
  return answer(decision.multiple ? optionsOf(pick) : [], text.trim() || undefined)
}

export function standingPick(decision: DropDecision & { pick?: DropPick | null }, version: number) {
  const { pick } = decision
  if (!pick || pick.beforeEdit) return null
  if (pick.version === version) return pick
  return {
    ...pick,
    choices: pick.choices.map((choice) => {
      const same = decision.options.filter((option) => option.title === choice.title)
      return { ...choice, option: same.length === 1 ? decision.options.indexOf(same[0]!) : -1 }
    }),
  }
}

export function pickFrom(decision: DropDecision, value: DecisionAnswer, version: number, by: string | null): DropPick {
  return {
    id: decision.id,
    choices: value.options.map((option) => ({ option, title: decision.options[option]!.title })),
    ...(value.text ? { text: value.text } : {}),
    question: decision.question,
    version,
    at: Date.now(),
    by,
  }
}
