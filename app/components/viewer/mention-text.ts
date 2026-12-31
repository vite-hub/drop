import { splitMentions } from "@vite-hub/ui/comments/core"
import { createVNode, type VNodeChild } from "vue"
import type { DropComment, DropPickMessage } from "#shared/types"

export type MentionedName = { id: string; name: string }

export const mentionedIn = (
  { mentions = [], mentionNames }: Pick<DropPickMessage, "mentions" | "mentionNames">,
  people: DropComment["people"] = [],
): MentionedName[] =>
  mentions.flatMap((id) => {
    const person = people.find((one) => one.id === id)
    const names = [mentionNames?.[id] ?? person?.name, person?.username]
    return names.flatMap((name) => (name ? [{ id, name }] : []))
  })

export const mentionText = (text: string, names: readonly MentionedName[] = []): VNodeChild[] =>
  splitMentions(text, names).map((part) =>
    typeof part === "string" ? part : createVNode("span", { "data-slot": "comment-mention" }, `@${part.name}`),
  )

export const MentionText = (props: { body: string; names?: readonly MentionedName[] }) =>
  mentionText(props.body, props.names)
MentionText.props = ["body", "names"]
