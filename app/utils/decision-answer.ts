import type { CommentAttachment, DropDecision, DropPick } from "#shared/types"

export type DecisionAnswer = { options: number[]; text?: string; images?: string[]; files?: File[]; message?: boolean }

type Extras = { text?: string; images: string[]; files: File[] }

const answer = (options: number[], { text, images, files }: Extras): DecisionAnswer | null =>
  options.length || text || images.length || files.length
    ? {
        options,
        ...(text ? { text } : {}),
        ...(images.length ? { images } : {}),
        ...(files.length ? { files } : {}),
      }
    : null

const optionsOf = (pick: DropPick | null) =>
  (pick?.choices ?? []).map((choice) => choice.option).filter((option) => option >= 0)

const imagesOf = (pick: DropPick | null) => (pick?.images ?? []).map((image) => image.id)

export function toggleOption(decision: DropDecision, pick: DropPick | null, option: number) {
  const chosen = pick?.choices.some((choice) => choice.option === option) ?? false
  const others = decision.multiple ? optionsOf(pick).filter((other) => other !== option) : []
  return answer(chosen ? others : [...others, option], { text: pick?.text, images: imagesOf(pick), files: [] })
}

export function writeAnswer(pick: DropPick | null, text: string, images: string[], files: File[]) {
  return answer(optionsOf(pick), { text: text.trim() || undefined, images, files })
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

export function pickFrom(
  decision: DropDecision,
  value: DecisionAnswer,
  version: number,
  by: string | null,
  before: DropPick | null,
): DropPick {
  const images: CommentAttachment[] = [
    ...(before?.images ?? []).filter((image) => value.images?.includes(image.id)),
    ...(value.files ?? []).map((file, index) => ({
      id: `pending-${index}`,
      filename: file.name,
      contentType: file.type,
      size: file.size,
      url: URL.createObjectURL(file),
    })),
  ]
  return {
    id: decision.id,
    choices: value.options.map((option) => ({ option, title: decision.options[option]!.title })),
    ...(value.text ? { text: value.text } : {}),
    ...(images.length ? { images } : {}),
    question: decision.question,
    version,
    at: Date.now(),
    by,
    ...(decision.decide ? {} : { mine: true as const }),
  }
}

export function tally(decision: DropDecision, votes: DropPick[], version: number) {
  const names = decision.options.map((): string[] => [])
  let ownWords = 0
  for (const vote of votes) {
    const { choices } = standingPick({ ...decision, pick: { ...vote, beforeEdit: undefined } }, version)!
    const picked = choices.filter((choice) => names[choice.option])
    if (!picked.length) ownWords++
    for (const choice of picked) names[choice.option]!.push(vote.mine ? "You" : (vote.by ?? "Someone"))
  }
  return { names, total: votes.length, ownWords }
}
