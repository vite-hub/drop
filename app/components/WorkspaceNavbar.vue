<script setup lang="ts">
defineProps<{ ui: { root: string; left?: string; title?: string } }>()
</script>
<template>
  <header class="flex shrink-0 items-center border-b border-default" :class="ui.root">
    <SidebarToggle v-if="$slots.leading" class="lg:hidden" />
    <div class="flex min-w-0 items-center gap-1.5" :class="ui.left">
      <slot name="left"
        ><slot name="leading" />
        <h1 class="flex items-center gap-1.5 text-highlighted" :class="ui.title"><slot name="title" /></h1>
        <slot name="trailing"
      /></slot>
    </div>
    <div v-if="$slots.right" class="ml-auto flex items-center gap-1.5"><slot name="right" /></div>
  </header>
</template>
