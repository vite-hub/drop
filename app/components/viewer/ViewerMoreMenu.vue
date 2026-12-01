<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui"

const open = defineModel<boolean>("open", { required: true })
const pop = defineModel<boolean>("pop", { required: true })
const props = defineProps<{
  items: DropdownMenuItem[][]
  details: boolean
  history: boolean
  reference?: HTMLElement
  handoff?: boolean
}>()

// SAFETY: the menu passes its own item to the slot; it types it `never` only because a computed list has no literal `slot` names.
const row = (item: unknown) => item as DropdownMenuItem
const keepFocus = (event: Event) => props.handoff && event.preventDefault()
const trigger = useTemplateRef<HTMLButtonElement>("trigger")
function giveBack(event: Event) {
  const button = trigger.value
  if (!button) return
  const { activeElement, body } = button.ownerDocument
  if (activeElement === body || (event.target instanceof Node && event.target.contains(activeElement)))
    button.focus({ preventScroll: true })
}
defineExpose({ giveBack })
</script>

<template>
  <UDropdownMenu
    v-model:open="open"
    :content="{ side: 'top', align: 'end', sideOffset: 10, collisionPadding: 8, onCloseAutoFocus: keepFocus }"
    :items="items"
    :modal="false"
    :ui="{ content: 'w-60 max-h-[min(36rem,calc(100dvh-5rem))]' }"
  >
    <UTooltip :disabled="open" text="More" :kbds="['I']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        ref="trigger"
        aria-keyshortcuts="I"
        aria-label="More"
        class="grid size-7 shrink-0 place-items-center rounded-md text-toned transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
        data-usage="more"
        type="button"
      >
        <UIcon name="i-mingcute-more-1-fill" class="size-4" />
      </button>
    </UTooltip>
    <template #value-trailing="{ item }">
      <span class="text-xs text-muted">{{ row(item).value }}</span>
      <UKbd v-for="kbd in row(item).kbds" :key="String(kbd)" size="sm" :value="String(kbd)" />
      <UIcon v-if="row(item).children" name="i-mingcute-right-line" class="size-4 shrink-0 text-dimmed" />
    </template>
  </UDropdownMenu>
  <UPopover
    v-if="details || history"
    v-model:open="pop"
    :content="{ side: 'top', sideOffset: 10, onCloseAutoFocus: giveBack }"
    :reference="reference"
    :ui="{ content: 'w-[min(24rem,calc(100vw-1rem))] max-h-[min(32rem,70dvh)] overflow-y-auto overscroll-contain' }"
  >
    <template #content>
      <div class="divide-y divide-default" data-drop-details>
        <slot v-if="details" name="details" />
        <slot v-if="history" name="history" />
      </div>
    </template>
  </UPopover>
</template>
