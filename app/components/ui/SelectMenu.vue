<script setup lang="ts">
import type { PopoverContentProps } from "reka-ui"
defineOptions({ inheritAttrs: false })
const emit = defineEmits<{ "update:modelValue": [value: string] }>()
const props = defineProps<{
  disabled?: boolean
  modelValue?: string
  items: { value: string; label: string }[]
  placeholder: string
  searchInput?: { placeholder: string }
  content?: PopoverContentProps
  size?: "xs"
  variant?: "ghost"
  trailingIcon?: string
  ui?: { content?: string }
}>()
const open = ref(false)
const current = computed(() => props.items.find((item) => item.value === props.modelValue))
const groups = computed(() => [
  {
    id: "choices",
    items: props.items.map((item) => ({ ...item, onSelect: () => emit("update:modelValue", item.value) })),
  },
])
</script>
<template>
  <UiPopover
    v-model:open="open"
    :content="content"
    :ui="{ content: ui?.content || 'w-(--reka-popover-trigger-width)' }"
  >
    <UiButton
      v-bind="$attrs"
      :label="current?.label || placeholder"
      :size="size"
      :disabled="disabled"
      :variant="variant ?? 'outline'"
      class="justify-between ring-accented"
      :trailing-icon="trailingIcon ?? 'i-mingcute-down-line'"
    />
    <template #content>
      <UiCommandPalette :groups="groups" :placeholder="searchInput?.placeholder ?? 'Search…'" @select="open = false">
        <template v-if="$slots.empty" #empty><slot name="empty" /></template>
      </UiCommandPalette>
    </template>
  </UiPopover>
</template>
