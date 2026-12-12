<script setup lang="ts">
import {
  ContextMenuItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
} from "reka-ui"
import { floatingPanel, type DropdownMenuItem as Row } from "~/utils/controls"
const props = defineProps<{
  items: Row[] | Row[][]
  context?: boolean
  portal?: HTMLElement
  iconClass?: string
}>()
function grouped(items: Row[] | Row[][]): items is Row[][] {
  return Array.isArray(items[0])
}
const groups = computed(() => (grouped(props.items) ? props.items : [props.items]))
const rowClass =
  "flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-sm text-default outline-none data-highlighted:bg-elevated data-[state=open]:bg-elevated data-disabled:pointer-events-none data-disabled:opacity-50"
function select(item: Row, event: Event) {
  item.onSelect?.(event)
  if (item.to && !event.defaultPrevented)
    void navigateTo(item.to, { external: !!item.target, open: item.target ? { target: item.target } : undefined })
}
</script>
<template>
  <template v-for="(group, index) in groups" :key="index">
    <div v-if="index" role="separator" class="my-1 border-t border-default" />
    <template v-for="(item, i) in group" :key="item.label ?? i">
      <DropdownMenuLabel v-if="item.type === 'label'" class="px-2.5 py-1.5 text-sm font-medium" :class="item.ui?.label"
        ><slot :name="item.slot || 'label'" :item="item">{{ item.label }}</slot></DropdownMenuLabel
      >
      <DropdownMenuSub v-else-if="item.children">
        <DropdownMenuSubTrigger :class="rowClass" :disabled="item.disabled">
          <Icon v-if="item.icon" :name="item.icon" class="size-4 shrink-0 text-muted" :class="iconClass" />
          <span class="flex-1"
            ><slot :name="(item.slot || 'item') + '-label'" :item="item">{{ item.label }}</slot></span
          >
          <slot :name="(item.slot || 'item') + '-trailing'" :item="item"
            ><Icon name="i-mingcute-right-line" class="size-4 text-dimmed"
          /></slot>
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal :to="portal"
          ><DropdownMenuSubContent
            :side-offset="6"
            :collision-padding="8"
            class="max-h-(--reka-dropdown-menu-content-available-height) w-52 overflow-auto p-1"
            :class="floatingPanel"
          >
            <UiMenuRows :items="item.children" :portal="portal" /> </DropdownMenuSubContent
        ></DropdownMenuPortal>
      </DropdownMenuSub>
      <component
        :is="context ? ContextMenuItem : item.type === 'checkbox' ? DropdownMenuCheckboxItem : DropdownMenuItem"
        v-else
        :disabled="item.disabled"
        :model-value="item.checked"
        :class="[rowClass, item.color === 'error' && 'text-error data-highlighted:bg-error/10']"
        @select="select(item, $event)"
      >
        <slot :name="item.slot || 'item'" :item="item">
          <Icon
            v-if="item.icon"
            :name="item.icon"
            class="size-4 shrink-0"
            :class="[iconClass, item.color !== 'error' && 'text-muted']"
          />
          <span class="min-w-0 flex-1"
            ><slot :name="(item.slot || 'item') + '-label'" :item="item">{{ item.label }}</slot
            ><span v-if="item.description" class="block text-xs text-muted">{{ item.description }}</span></span
          >
          <slot :name="(item.slot || 'item') + '-trailing'" :item="item"
            ><UiKbd v-for="key in item.kbds" :key="key" :value="key" size="sm" /><Icon
              v-if="item.checked"
              name="i-mingcute-check-line"
              class="size-4"
          /></slot>
        </slot>
      </component>
    </template>
  </template>
</template>
