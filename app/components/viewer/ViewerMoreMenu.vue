<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"

const open = defineModel<boolean>("open", { required: true })
const pop = defineModel<boolean>("pop", { required: true })
const props = defineProps<{
  items: DropdownMenuItem[][]
  active?: boolean
  details: boolean
  reference?: HTMLElement
  handoff?: boolean
  bare?: boolean
}>()
const emit = defineEmits<{ restoreFocus: [] }>()

const labelSlots = ["item-label", "value-label"] as const
const keepFocus = (event: Event) => props.handoff && event.preventDefault()
const ownLetters = (event: KeyboardEvent) =>
  event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && event.stopPropagation()
const mounted = useMounted()
const portal = useTemplateRef<HTMLElement>("portal")
const focusReturn = useViewerPopoverReturn(() => emit("restoreFocus"))
defineExpose({ portal })
</script>

<template>
  <Teleport v-if="mounted" to="body">
    <div ref="portal" class="relative z-[60]" @keydown="ownLetters" />
  </Teleport>
  <UiDropdownMenu
    v-if="!bare"
    v-model:open="open"
    :content="{ side: 'top', align: 'end', sideOffset: 10, collisionPadding: 8, onCloseAutoFocus: keepFocus }"
    :items="items"
    :modal="false"
    :portal="portal ?? undefined"
    :ui="{
      itemLeadingIcon: 'size-3.75 self-center',
      content:
        'w-60 pointer-coarse:[&_[role^=menuitem]]:min-h-11 max-h-[min(36rem,var(--reka-dropdown-menu-content-available-height))] origin-bottom-right motion-safe:data-[state=open]:animate-[more-in_160ms_var(--ease-out)]',
    }"
  >
    <UiTooltip :disabled="open" text="More" :kbds="['I']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        aria-keyshortcuts="I"
        aria-label="More"
        class="relative grid size-7 shrink-0 place-items-center rounded-md text-toned transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
        data-usage="more"
        type="button"
      >
        <Icon name="i-mingcute-more-1-fill" class="size-4" />
        <span
          v-if="active"
          aria-hidden="true"
          class="absolute top-1 right-1 size-1.5 rounded-full bg-tool"
          data-more-on
        />
      </button>
    </UiTooltip>
    <template v-for="slot in labelSlots" #[slot]="{ item }">
      <span :data-usage="item.usageControl">{{ item.label }}</span>
    </template>
    <template #value-trailing="{ item }">
      <span class="text-xs text-muted">{{ item.value }}</span>
      <UiKbd v-for="kbd in item.kbds" :key="String(kbd)" size="sm" :value="String(kbd)" />
      <Icon v-if="item.children" name="i-mingcute-right-line" class="size-4 shrink-0 text-dimmed" />
    </template>
  </UiDropdownMenu>
  <UiPopover
    v-model:open="pop"
    :content="{ side: 'top', sideOffset: 10, ...focusReturn }"
    :reference="reference"
    :ui="{ content: 'w-[min(24rem,calc(100vw-1rem))] max-h-[min(32rem,70dvh)] overflow-y-auto overscroll-contain' }"
  >
    <template #content>
      <div class="divide-y divide-default" data-drop-details>
        <slot v-if="details" name="details" />
        <slot name="activity" />
      </div>
    </template>
  </UiPopover>
</template>
