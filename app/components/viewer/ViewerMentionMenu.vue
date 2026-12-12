<script setup lang="ts">
import { PluginKey } from "@tiptap/pm/state"
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion"
import type { Editor } from "@tiptap/vue-3"
import { computePosition, flip, offset, shift } from "@floating-ui/dom"
import { floatingPanel } from "~/utils/controls"

type Entry = { label: string; avatar?: { src?: string; alt: string }; emoji?: string; keywords?: string[] }
const props = defineProps<{ editor: Editor; items: Entry[]; char: "@" | ":"; limit: number }>()
const key = new PluginKey("suggestions" + props.char)
const menu = useTemplateRef<HTMLElement>("menu")
const active = shallowRef<SuggestionProps<Entry>>()
const index = ref(0)
const style = ref({ left: "0", top: "0" })
async function show(next: SuggestionProps<Entry>) {
  active.value = next
  index.value = 0
  await nextTick()
  const rect = next.clientRect?.()
  if (!menu.value || !rect) return
  const { x, y } = await computePosition(
    { getBoundingClientRect: () => rect, contextElement: props.editor.view.dom },
    menu.value,
    { strategy: "fixed", placement: "bottom-start", middleware: [offset(6), flip(), shift({ padding: 8 })] },
  )
  if (active.value === next) style.value = { left: x + "px", top: y + "px" }
}
onMounted(() => {
  const editor = props.editor
  editor.registerPlugin(
    Suggestion<Entry>({
      editor,
      pluginKey: key,
      char: props.char,
      items({ query }) {
        const search = query.toLowerCase()
        return props.items
          .filter(
            (item) => item.label.toLowerCase().includes(search) || item.keywords?.some((word) => word.includes(search)),
          )
          .slice(0, props.limit)
      },
      command: ({ range, props: item }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent(item.emoji ?? "@" + item.label + " ")
          .run(),
      render: () => ({
        onStart: show,
        onUpdate: show,
        onExit: () => {
          active.value = undefined
        },
        onKeyDown: ({ event }) => {
          const current = active.value
          if (!current?.items.length) return false
          if (event.key === "Enter" || event.key === "Tab") {
            current.command(current.items[index.value]!)
            return true
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return false
          index.value =
            (index.value + (event.key === "ArrowDown" ? 1 : -1) + current.items.length) % current.items.length
          menu.value?.children[index.value]?.scrollIntoView({ block: "nearest" })
          return true
        },
      }),
    }),
    (suggestions, plugins) => [suggestions, ...plugins],
  )
})
onBeforeUnmount(() => {
  if (!props.editor.isDestroyed) props.editor.unregisterPlugin(key)
})
</script>
<template>
  <Teleport to="body"
    ><div
      v-if="active?.items.length"
      ref="menu"
      role="listbox"
      :aria-label="char === '@' ? 'People' : 'Emoji'"
      class="fixed max-h-64 min-w-44 overflow-y-auto p-1 text-sm"
      :class="floatingPanel"
      :style="style"
    >
      <button
        v-for="(item, i) in active.items"
        :key="i"
        type="button"
        role="option"
        :aria-selected="index === i"
        class="flex w-full items-center gap-2 rounded-md p-1.5 aria-selected:bg-elevated"
        @pointermove="index = i"
        @mousedown.prevent="active.command(item)"
      >
        <UiAvatar v-if="item.avatar" v-bind="item.avatar" size="2xs" /><span v-else>{{ item.emoji }}</span
        >{{ item.label }}
      </button>
    </div></Teleport
  >
</template>
