<script setup lang="ts">
const mode = useColorMode()
</script>
<template>
  <UiButton
    aria-label="Toggle color mode"
    variant="ghost"
    :icon="mode.value === 'dark' ? 'i-mingcute-moon-line' : 'i-mingcute-sun-line'"
    @click="mode.preference = mode.value === 'dark' ? 'light' : 'dark'"
  />
</template>
