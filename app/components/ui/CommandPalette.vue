<script setup lang="ts">
import { ListboxRoot, ListboxFilter, ListboxContent, ListboxItem, ListboxGroup, ListboxGroupLabel } from "reka-ui"
import Fuse from "fuse.js"
import type { CommandPaletteGroup, CommandPaletteItem } from "~/utils/controls"
const props = defineProps<{
  groups: CommandPaletteGroup<CommandPaletteItem>[]
  placeholder: string
  loading?: boolean
  close?: boolean
  ui?: { empty?: string }
}>()
const term = defineModel<string>("searchTerm", { default: "" })
const emit = defineEmits<{ "update:open": [value: boolean]; select: [] }>()
const filtered = computed(() =>
  props.groups
    .map((group) => {
      if (group.ignoreFilter || !term.value.trim()) return group
      const matches = new Fuse(group.items, {
        keys: ["label", "suffix", "description", "keywords"],
        threshold: 0.35,
        ignoreLocation: true,
      }).search(term.value.trim())
      return { ...group, items: matches.map((result) => result.item) }
    })
    .filter((group) => group.items.length),
)
function choose(item: CommandPaletteItem, event: Event) {
  item.onSelect?.(event)
  if (event.defaultPrevented) return
  emit("select")
  if (item.to)
    void navigateTo(item.to, { external: !!item.target, open: item.target ? { target: item.target } : undefined })
}
</script>
<template>
  <ListboxRoot class="flex min-h-0 flex-col divide-y divide-default" loop :highlight-on-hover="true">
    <div class="flex shrink-0 items-center gap-2 px-3">
      <Icon
        :name="loading ? 'i-mingcute-loading-line' : 'i-mingcute-search-line'"
        class="size-5 text-muted"
        :class="loading && 'animate-spin'"
      />
      <ListboxFilter
        v-model="term"
        autofocus
        :placeholder="placeholder"
        :aria-label="placeholder"
        class="h-12 min-w-0 flex-1 text-base outline-none placeholder:text-dimmed md:text-sm"
      />
      <UiButton
        v-if="close"
        icon="i-mingcute-close-line"
        aria-label="Close"
        size="sm"
        variant="ghost"
        @click="emit('update:open', false)"
      />
    </div>
    <ListboxContent
      class="max-h-90 min-h-0 divide-y divide-default overflow-auto overscroll-contain text-sm outline-none"
    >
      <ListboxGroup v-for="group in filtered" :key="group.id" class="p-1">
        <ListboxGroupLabel v-if="group.label" class="px-1.5 py-1 text-xs font-medium text-highlighted">{{
          group.label
        }}</ListboxGroupLabel>
        <ListboxItem
          v-for="(item, index) in group.items"
          :key="item.id ?? index"
          :value="group.id + '-' + index"
          :disabled="item.disabled"
          class="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-muted data-disabled:opacity-50"
          @select="choose(item, $event)"
        >
          <Icon v-if="item.icon" :name="item.icon" class="mt-0.5 size-4 shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <div class="flex gap-2">
              <span class="truncate">{{ item.label }}</span
              ><span v-if="item.suffix" class="truncate text-muted">{{ item.suffix }}</span>
            </div>
            <p v-if="item.description" class="line-clamp-2 text-muted">{{ item.description }}</p>
          </div>
          <Icon v-if="item.active" name="i-mingcute-check-line" class="size-4" /><UiKbd
            v-for="key in item.kbds"
            :key="key"
            :value="key"
          /> </ListboxItem
      ></ListboxGroup>
      <div v-if="!filtered.length" class="text-center" :class="ui?.empty">
        <slot name="empty">Nothing matches.</slot>
      </div>
    </ListboxContent>
    <div v-if="$slots.footer" class="shrink-0"><slot name="footer" /></div>
  </ListboxRoot>
</template>
