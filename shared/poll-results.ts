import type { DropChoice, DropDecision, DropPick, PollVoter } from "#shared/types"
import { hex, sha256 } from "#shared/utils/bytes"

export function questionContent(decision: DropDecision) {
  return JSON.stringify([
    decision.question,
    Boolean(decision.multiple),
    decision.options.map((option) => [
      option.title,
      option.sourceTitle,
      option.detail,
      option.image?.src,
      option.recommended,
    ]),
  ])
}

export async function questionSeal(decision: DropDecision) {
  const digest = await sha256(new TextEncoder().encode(questionContent(decision)))
  return `${decision.decide ? "d" : "p"}${hex(digest).slice(0, 16)}`
}

export function choiceAt(decision: DropDecision, option: number): DropChoice {
  const { title, sourceTitle } = decision.options[option]!
  return { option, title, ...(sourceTitle === undefined ? {} : { sourceTitle }) }
}

export function choicesFor(decision: DropDecision, pick: DropPick, version: number) {
  if (pick.version === version && !pick.beforeEdit) return pick.choices
  return pick.choices.map((choice) => {
    const matches = (option: DropDecision["options"][number]) =>
      choice.sourceTitle === undefined
        ? (option.sourceTitle ?? option.title) === choice.title
        : option.sourceTitle === choice.sourceTitle && option.title === choice.title
    const first = decision.options.findIndex(matches)
    return { ...choice, option: first === decision.options.findLastIndex(matches) ? first : -1 }
  })
}

export function tally(decision: DropDecision, votes: DropPick[], version: number) {
  const voters = decision.options.map((): PollVoter[] => [])
  let ownWords = 0
  for (const vote of votes) {
    if (!vote.choices.length && vote.text) ownWords++
    const options = new Set(choicesFor(decision, vote, version).map((choice) => choice.option))
    const voter = { name: vote.mine ? "You" : (vote.by ?? "Someone"), ...(vote.image ? { image: vote.image } : {}) }
    for (const option of options) voters[option]?.push(voter)
  }
  return { voters, total: votes.length, ownWords }
}
