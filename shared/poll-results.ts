import type { DropDecision, DropPick } from "#shared/types"

export function choicesFor(decision: DropDecision, pick: DropPick, version: number) {
  if (pick.version === version && !pick.beforeEdit) return pick.choices
  const titles = decision.options.map((option) => option.title)
  return pick.choices.map((choice) => {
    const first = titles.indexOf(choice.title)
    return { ...choice, option: first === titles.lastIndexOf(choice.title) ? first : -1 }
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
