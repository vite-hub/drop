<script setup lang="ts">
import type { PendingAttachment } from "vite-hub/ui"

defineProps<{ picks: PendingAttachment[] }>()
const emit = defineEmits<{ remove: [pick: PendingAttachment] }>()
</script>

<template>
  <div v-if="picks.length" class="flex flex-wrap gap-1.5">
    <span
      v-for="pick in picks"
      :key="pick.id"
      class="relative size-12 overflow-hidden rounded-md border border-default bg-elevated"
    >
      <img :alt="pick.file.name" class="size-full object-cover" :src="pick.previewUrl" />
      <button
        :aria-label="`Remove ${pick.file.name || 'image'}`"
        class="absolute top-0.5 right-0.5 grid size-4 cursor-pointer place-items-center rounded-full bg-black/60 text-white before:absolute before:-inset-2"
        type="button"
        @click="emit('remove', pick)"
      >
        <Icon class="size-2.5" name="i-mingcute-close-line" />
      </button>
    </span>
  </div>
</template>
