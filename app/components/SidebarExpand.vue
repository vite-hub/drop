<script setup lang="ts">
const { hidden, toggle } = useSidebarHidden()
const updateReady = useUpdateReady()
</script>

<template>
  <UiTooltip v-if="hidden" :kbds="['meta', 'b']" :text="updateReady ? 'Show sidebar. Update ready' : 'Show sidebar'">
    <UiButton
      :aria-label="updateReady ? 'Show sidebar, update ready' : 'Show sidebar'"
      class="relative hidden lg:flex"
      icon="i-mingcute-layout-left-line"
      size="sm"
      variant="ghost"
      @click="toggle"
    >
      <template v-if="updateReady" #trailing>
        <span class="absolute top-1 right-1 size-1.5 rounded-full bg-info ring-2 ring-(--ui-bg)" />
      </template>
    </UiButton>
  </UiTooltip>
</template>
