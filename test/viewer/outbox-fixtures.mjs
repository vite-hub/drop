import { vi } from "vite-plus/test"
import { effectScope, onScopeDispose, readonly, ref, shallowRef, toRaw, toValue, watch } from "vue"
import { createEventHook, createInjectionState, until, useEventListener, useTimeoutFn } from "@vueuse/core"
import { keys } from "../../app/utils/keys.ts"
import { toThread } from "../../app/utils/comment-threads.ts"

export const ada = { id: "ada", name: "Ada", image: null }
export const place = { kind: "area", selector: "#chart", ox: 10, oy: 20, ow: 100, oh: 200, label: "Chart" }
export const commentFields = () => ({
  quote: null,
  suggestion: null,
  at: null,
  pdfPage: null,
  ink: null,
  page: null,
  authorId: ada.id,
  authorName: ada.name,
  authorImage: ada.image,
  agent: null,
  mentions: [],
  resolved: false,
  resolvedAt: null,
  createdAt: 1,
  editedAt: null,
  version: 1,
  mine: true,
  replies: [],
  attachments: [],
  people: [],
})

export const vueState = { readonly, ref, shallowRef, toRaw }
export const outboxImports = {
  until,
  toValue,
  watch,
  onScopeDispose,
  effectScope,
  createEventHook,
  createInjectionState,
  useEventListener,
  useTimeoutFn,
  useOnline: () => ref(true),
  keys,
  toThread,
}

export async function loadOutbox(stubs) {
  for (const [name, value] of Object.entries(stubs)) vi.stubGlobal(name, value)
  // Nuxt auto-imports the outbox's utils, which read toThread as they load.
  const outboxUtils = await import("../../app/utils/comment-outbox.ts")
  for (const [name, value] of Object.entries(outboxUtils)) vi.stubGlobal(name, value)
  vi.stubGlobal("window", new EventTarget())
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }))
  const { createCommentsOutbox } = await import("../../app/composables/useCommentsOutbox.ts")
  const { provideDrop } = await import("../../app/composables/useDrop.ts")
  return { createCommentsOutbox, provideDrop, outboxUtils }
}
