<script setup lang="ts">
import { ContextMenuRoot, ContextMenuTrigger, ContextMenuPortal, ContextMenuContent } from "reka-ui"
import { type DropdownMenuItem, type FocusEvents, floatingPanel } from "~/utils/controls"
defineProps<{ items: DropdownMenuItem[][]; content?: FocusEvents }>()
</script>
<template>
  <ContextMenuRoot
    ><ContextMenuTrigger as-child><slot /></ContextMenuTrigger>
    <ContextMenuPortal
      ><ContextMenuContent v-bind="content" class="min-w-44 p-1" :class="floatingPanel"
        ><UiMenuRows :items="items" context /></ContextMenuContent
    ></ContextMenuPortal>
  </ContextMenuRoot>
</template>
