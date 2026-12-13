import { shallowRef } from "vue"
import type { DropComment } from "#shared/types"

const logos = import.meta.glob<string>("../../public/agents/*", { import: "default", query: "?inline" })
const loaded = new Map<string, Ref<string | null>>()

export function frameAvatar(image: string | null | undefined) {
  if (!image) return null
  const load = logos[`../../public${image}`]
  if (load) {
    const cached = loaded.get(image)
    if (cached) return cached.value
    const src = shallowRef<string | null>(null)
    loaded.set(image, src)
    void load().then(
      (url) => (src.value = url),
      (error: unknown) => reportClientError("agent-logo", error),
    )
    return src.value
  }
  const url = URL.parse(image)
  return url?.protocol === "https:" ? url.href : null
}

type Message = Pick<DropComment, "authorId" | "agent">

export function answeredBy(thread: Message & Pick<DropComment, "replies">) {
  const key = (message: Message) => JSON.stringify([message.authorId, message.agent?.name])
  const seen = new Set([key(thread)])
  const people: { name: string; image: string | null }[] = []
  for (const reply of thread.replies) {
    if (seen.has(key(reply))) continue
    seen.add(key(reply))
    const { name, image } = reply.agent ?? { name: reply.authorName, image: reply.authorImage }
    people.push({ name, image: frameAvatar(image) })
  }
  return { repliers: people.slice(0, people.length > 3 ? 2 : 3), answered: people.length }
}
