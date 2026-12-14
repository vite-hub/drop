<script setup lang="ts">
const open = useMobileSidebar()
</script>
<template>
  <UiButton aria-label="Open sidebar" icon="i-mingcute-menu-line" size="sm" variant="ghost" @click="open = true" />
</template>
