import type { DropChoice, DropDecision, DropPick } from "#shared/types"

export function choiceAt(decision: DropDecision, option: number): DropChoice {
  const { title, sourceTitle } = decision.options[option]!
  return { option, title, ...(sourceTitle === undefined ? {} : { sourceTitle }) }
}

export function choicesFor(decision: DropDecision, pick: DropPick, version: number) {
  if (pick.version === version && !pick.beforeEdit) return pick.choices
  const titles = decision.options.map((option) => option.sourceTitle ?? option.title)
  return pick.choices.map((choice) => {
    const title = choice.sourceTitle ?? choice.title
    const first = titles.indexOf(title)
    return { ...choice, option: first === titles.lastIndexOf(title) ? first : -1 }
  })
}

export function tally(decision: DropDecision, votes: DropPick[], version: number) {
  const names = decision.options.map((): string[] => [])
  let ownWords = 0
  for (const vote of votes) {
    if (!vote.choices.length && vote.text) ownWords++
    const options = new Set(choicesFor(decision, vote, version).map((choice) => choice.option))
    for (const option of options) names[option]?.push(vote.mine ? "You" : (vote.by ?? "Someone"))
  }
  return { names, total: votes.length, ownWords }
}
