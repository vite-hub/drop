<script setup lang="ts">
const mode = useColorMode()
</script>
<template>
  <UiSwitch
    aria-label="Dark mode"
    :model-value="mode.value === 'dark'"
    @update:model-value="mode.preference = $event ? 'dark' : 'light'"
  />
</template>
