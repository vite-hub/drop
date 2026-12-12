<script setup lang="ts">
import { DropdownMenuRoot, DropdownMenuTrigger, DropdownMenuPortal, DropdownMenuContent } from "reka-ui"
import { twMerge } from "tailwind-merge"
import { floatingPanel, type DropdownMenuItem, type DropdownMenuProps } from "~/utils/controls"
const open = defineModel<boolean>("open", { default: false })
const { modal = true } = defineProps<{
  items: DropdownMenuItem[] | DropdownMenuItem[][]
  content?: DropdownMenuProps["content"]
  modal?: boolean
  portal?: HTMLElement
  ui?: { itemLeadingIcon?: string; content?: string }
}>()
</script>
<template>
  <DropdownMenuRoot v-model:open="open" :modal="modal">
    <DropdownMenuTrigger as-child><slot /></DropdownMenuTrigger>
    <DropdownMenuPortal :to="portal">
      <DropdownMenuContent
        :side-offset="6"
        :collision-padding="8"
        v-bind="content"
        :class="
          twMerge(
            floatingPanel,
            'max-h-(--reka-dropdown-menu-content-available-height) min-w-44 overflow-y-auto rounded-[12px] p-1 py-2',
            ui?.content,
          )
        "
      >
        <UiMenuRows :items="items" :portal="portal" :icon-class="ui?.itemLeadingIcon">
          <template v-for="(_, name) in $slots" #[name]="scope"><slot :name="name" v-bind="scope" /></template>
        </UiMenuRows>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
