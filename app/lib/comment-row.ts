import type { CommentActor, CommentThread, CommentUser } from "vite-hub/comments/client"
import { AvatarStack, type AvatarStackPerson, RelativeTime } from "vite-hub/ui"
import { type PropType, computed, defineComponent, h } from "vue"

type Written = { author: CommentUser; actor?: CommentActor }

const nameOf = (user: CommentUser) => user.name ?? user.id
const writerPerson = ({ author, actor }: Written): AvatarStackPerson =>
  actor
    ? { id: `${author.id}:${actor.id}`, name: actor.name ?? actor.id, ...(actor.image ? { image: actor.image } : {}) }
    : { id: author.id, name: nameOf(author), ...(author.image ? { image: author.image } : {}) }
const writerName = ({ author, actor }: Written) =>
  actor ? `${actor.name ?? actor.id} (${nameOf(author)})` : nameOf(author)

function repliers(thread: Pick<CommentThread, "author" | "actor" | "messages">): AvatarStackPerson[] {
  const starter = writerPerson(thread).id
  const seen = new Set([starter])
  const people: AvatarStackPerson[] = []
  for (const message of thread.messages.slice(1).toReversed()) {
    const person = writerPerson(message)
    if (seen.has(person.id)) continue
    seen.add(person.id)
    people.push(person)
  }
  return people
}

const list = (names: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(names)

export const CommentRow = defineComponent({
  name: "CommentRow",
  props: {
    thread: { required: true, type: Object as PropType<CommentThread> },
    text: { default: "", type: String },
    detached: Boolean,
    site: Boolean,
  },
  setup(props, { slots }) {
    const replies = computed(() => props.thread.messages.length - 1)
    const faces = computed(() => repliers(props.thread))
    return () => {
      const { thread } = props
      const count = replies.value
      return [
        h("span", { "data-slot": "comment-list-number" }, thread.n ? String(thread.n) : ""),
        h(AvatarStack, { "aria-hidden": "true", people: [writerPerson(thread)], size: "sm" }),
        h("span", { "data-slot": "comment-list-body" }, [
          h("span", { "data-slot": "comment-list-text" }, slots.default?.() ?? props.text),
          h("span", { "data-slot": "comment-list-meta" }, [
            h("span", writerName(thread)),
            h(RelativeTime, { at: thread.updatedAt }),
            count > 0
              ? h("span", { "data-comment-repliers": "", class: "inline-flex items-center gap-1" }, [
                  faces.value.length
                    ? h(AvatarStack, {
                        "aria-hidden": "true",
                        class: "[--vh-avatar-size:1.125rem]",
                        max: 3,
                        people: faces.value,
                        size: "sm",
                      })
                    : null,
                  `${count} ${count === 1 ? "reply" : "replies"}`,
                  faces.value.length
                    ? h("span", { class: "sr-only" }, ` from ${list(faces.value.map((person) => person.name))}`)
                    : null,
                ])
              : null,
            thread.status === "resolved" ? h("span", "Resolved") : null,
            props.detached ? h("span", { "data-slot": "comment-list-detached" }, "Detached") : null,
            props.site && thread.subject.kind === "page" ? h("span", thread.subject.id) : null,
          ]),
        ]),
      ]
    }
  },
})
