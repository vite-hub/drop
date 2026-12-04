<script setup lang="ts">
import type { PickerCommand, ViewerVariants } from "~/composables/useViewerFrame"

const props = defineProps<{ state: ViewerVariants }>()
const emit = defineEmits<{ command: [command: PickerCommand, index?: number] }>()
const shown = computed(() => props.state.variants[props.state.current]!)
const count = computed(() => props.state.variants.length)
const listOpen = ref(false)
const list = useTemplateRef<HTMLElement>("list")
const name = (variant: ViewerVariants["variants"][number]) => variant.label || variant.id
function pick(index: number | "canvas") {
  listOpen.value = false
  if (index === "canvas") emit("command", "canvas")
  else emit("command", "show", index)
}
function focusCurrent(event: Event) {
  event.preventDefault()
  list.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
function onListKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
  const digit = /^[1-9]$/.test(event.key)
  if (!digit && event.key !== "Escape") return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat) return
  if (!digit) pick("canvas")
  else if (Number(event.key) <= count.value) pick(Number(event.key) - 1)
}
function key(event: KeyboardEvent) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
  const n = Number(event.key)
  if (/^[1-9]$/.test(event.key) && n <= count.value) emit("command", "show", n - 1)
  else if (event.key === "ArrowLeft") emit("command", "prev")
  else if (event.key === "ArrowRight") emit("command", "next")
  else if (event.key === "Escape") emit("command", "canvas")
  else return
  event.preventDefault()
}
</script>

<template>
  <div
    aria-label="Prototype"
    class="items-tab pointer-events-auto flex max-w-full min-w-0 shrink-0 items-center border border-default bg-default pr-1 text-xs text-muted"
    data-items-tab
    data-state="tab"
    role="group"
    @keydown="key"
  >
    <UPopover
      v-model:open="listOpen"
      :content="{ align: 'center', side: 'top', sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent }"
      :ui="{ content: 'w-[min(22rem,calc(100vw-1rem))] max-h-[min(30rem,70dvh)] overflow-y-auto overscroll-contain' }"
    >
      <button
        :aria-label="`${name(shown)}, ${state.current + 1} of ${count}. ${listOpen ? 'Hide' : 'Show'} every item`"
        class="flex h-7 max-w-[32ch] min-w-0 shrink items-center gap-1.5 pr-1 pl-2.5 outline-none hover:text-toned focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
        data-variant-count
        :title="shown.note || undefined"
        type="button"
      >
        <span aria-live="polite" class="min-w-0 truncate font-medium">{{ name(shown) }}</span>
        <span class="shrink-0 text-dimmed tabular-nums">{{ state.current + 1 }}&nbsp;/ {{ count }}</span>
      </button>
      <template #content>
        <nav ref="list" aria-label="Items" class="p-1" @keydown="onListKey">
          <ol class="grid gap-px">
            <li v-for="(variant, index) in state.variants" :key="variant.id || index">
              <button
                :aria-current="index === state.current ? 'page' : undefined"
                class="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset aria-[current=page]:bg-accented/70"
                type="button"
                @click="pick(index)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium text-highlighted">{{ name(variant) }}</span>
                  <span v-if="variant.note" class="line-clamp-2 text-xs text-muted">{{ variant.note }}</span>
                </span>
                <UKbd v-if="index < 9" class="mt-0.5 shrink-0" :value="String(index + 1)" />
              </button>
            </li>
          </ol>
          <div class="mt-1 border-t border-default pt-1">
            <button
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset"
              type="button"
              @click="pick('canvas')"
            >
              <UIcon aria-hidden="true" class="size-4 shrink-0" name="i-mingcute-layout-grid-line" />
              <span class="flex-1">Canvas, every item side by side</span>
              <UKbd class="shrink-0" value="Esc" />
            </button>
          </div>
        </nav>
      </template>
    </UPopover>
    <UTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['→']" text="Next">
      <button
        aria-keyshortcuts="ArrowRight"
        aria-label="Next"
        class="item-arrow"
        type="button"
        @click="emit('command', 'next')"
      >
        <UIcon aria-hidden="true" class="size-3.5" name="i-mingcute-down-line" />
      </button>
    </UTooltip>
    <UTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['←']" text="Previous">
      <button
        aria-keyshortcuts="ArrowLeft"
        aria-label="Previous"
        class="item-arrow"
        type="button"
        @click="emit('command', 'prev')"
      >
        <UIcon aria-hidden="true" class="size-3.5" name="i-mingcute-up-line" />
      </button>
    </UTooltip>
  </div>
</template>

<style scoped>
.items-tab {
  position: relative;
  z-index: 1;
  margin-bottom: calc(-0.5rem - 1px - var(--tab-tuck, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border-radius: 8px;
}

.item-arrow {
  display: inline-flex;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  outline: none;
  touch-action: manipulation;
}

@media (hover: hover) {
  .item-arrow:hover {
    background: var(--ui-bg-elevated);
    color: var(--ui-text-toned);
  }
}

.item-arrow:focus-visible {
  box-shadow: inset 0 0 0 2px var(--ui-border-inverted);
}

@media (pointer: coarse) {
  .items-tab {
    column-gap: 4px;
  }

  .items-tab > button {
    min-width: 44px;
    height: 44px;
  }

  .items-tab > button > :deep(*) {
    pointer-events: none;
  }
}
</style>
