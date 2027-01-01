import type { Ref } from "vue"
import { promiseTimeout } from "@vueuse/core"
import type { CommentUser } from "vite-hub/comments/client"

export const [provideReviewDraft, injectReviewDraft] = createInjectionState(
  (drop?: () => string, legacyDrop?: () => string | undefined) => {
    const body = ref("")
    const images = useImagePicks()
    const mentions = ref<string[]>([])
    const people = ref<CommentUser[]>([])
    const session = drop ? useMe() : undefined
    const scope = computed(() => JSON.stringify([session?.data.value?.id ?? null, drop?.()]))
    async function rememberPeople(found: CommentUser[]) {
      const owner = scope.value
      await promiseTimeout(0)
      if (scope.value !== owner) return []
      people.value = [...new Map([...people.value, ...found].map((person) => [person.id, person])).values()]
      return found
    }
    watch(
      body,
      (text) => {
        if (!text) {
          mentions.value = []
          people.value = []
        }
      },
      { flush: "sync" },
    )
    function persist(textRef: Ref<string>, reset: () => void, thread?: string) {
      if (!session) return
      onMounted(() => {
        function readDraft(key: string) {
          try {
            return localStorage.getItem(key) ?? ""
          } catch {
            return ""
          }
        }
        function saveDraft(key: string, text: string) {
          try {
            if (text) localStorage.setItem(key, text)
            else localStorage.removeItem(key)
          } catch {}
        }

        function restoreDraft(key: string, previous?: string, thread?: string) {
          const current = readDraft(key)
          if (current || !previous) return current
          const oldKey = `drop-review-draft:v2:${previous}${thread ? ":thread:" + thread : ""}`
          const text = readDraft(oldKey)
          if (text) {
            saveDraft(key, text)
            if (readDraft(key) === text) saveDraft(oldKey, "")
          }
          return text
        }

        let key: string | undefined
        let ready = false
        watch(
          [scope, session.status],
          ([owner, state]) => {
            ready ||= state === "success"
            if (!ready) return
            const next = `drop-review-draft:v2:${owner}${thread ? ":thread:" + thread : ""}`
            if (key === next) return
            key = undefined
            reset()
            const legacy = legacyDrop?.()
            const previous = legacy && JSON.stringify([session.data.value?.id ?? null, legacy])
            textRef.value = restoreDraft(next, previous && previous !== owner ? previous : undefined, thread)
            key = next
          },
          { immediate: true, flush: "sync" },
        )
        watch(
          textRef,
          (text) => {
            if (key) saveDraft(key, text)
          },
          { flush: "sync" },
        )
      })
    }
    persist(body, () => {
      images.clear()
      mentions.value = []
      people.value = []
    })
    function clear() {
      body.value = ""
      images.clear()
    }

    return { body, images, mentions, people, rememberPeople, clear, scope, persist }
  },
)
