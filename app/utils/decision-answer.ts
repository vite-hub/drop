import { choiceAt, choicesFor } from "#shared/poll-results"
import type { CommentAttachment, DropDecision, DropPick, DropPickMessage } from "#shared/types"

export type DecisionAnswer = {
  options: number[]
  text?: string
  images?: string[]
  files?: File[]
  message?: boolean
  mentions?: string[]
}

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
  return { ...pick, choices: choicesFor(decision, pick, version) }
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
    choices: value.options.map((option) => choiceAt(decision, option)),
    ...(value.text ? { text: value.text } : {}),
    ...(images.length ? { images } : {}),
    question: decision.question,
    version,
    at: Date.now(),
    by,
    ...(decision.decide ? {} : { mine: true as const }),
  }
}

export function optimisticAnswer(
  decision: DropDecision & { votes?: DropPick[]; thread?: DropPickMessage[] },
  pick: DropPick | null,
  owner: boolean,
  thread = decision.thread ?? [],
) {
  if (decision.decide) return { pick, thread, votes: undefined }
  if (!pick && !owner) return { pick, votes: undefined, thread: thread.filter((message) => message.mine) }
  const votes = decision.votes && [...decision.votes.filter((vote) => !vote.mine), ...(pick ? [pick] : [])]
  return { pick, thread, votes }
}
