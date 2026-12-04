<script setup lang="ts">
const { version } = useRuntimeConfig().public
const seen = useSeenVersion()
if (!seen.value) seen.value = version

const { data: notes } = await useAsyncData("whats-new", () => useContent("releases").get(`/${version}`), {
  immediate: seen.value !== version,
})
</script>

<template>
  <UTooltip v-if="notes && seen !== version" :text="String(notes.data.title)">
    <NuxtLink
      class="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm font-medium text-highlighted transition-colors outline-none hover:bg-accented/60 focus-visible:ring-2 focus-visible:ring-(--ring)"
      to="/docs/changelog"
      @click="seen = version"
    >
      <span class="relative shrink-0">
        <UIcon name="i-mingcute-gift-line" class="block size-4" />
        <span class="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-info ring-2 ring-(--ui-bg-muted)" />
      </span>
      <span class="truncate">What's new</span>
      <span class="ml-auto shrink-0 text-xs font-normal text-dimmed">v{{ version }}</span>
    </NuxtLink>
  </UTooltip>
</template>
