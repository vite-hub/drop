<script setup lang="ts">
import type { DropSummary } from "#shared/types"

const { team, shared, pending } = defineProps<{ team?: string; shared: DropSummary[]; pending: boolean }>()
const emit = defineEmits<{ navigate: [] }>()
const folders = computed(() => shared.filter((drop) => drop.teamFolder && (!team || drop.team === team)))
</script>

<template>
  <div v-if="pending && !folders.length" class="space-y-1.5 px-2.5 py-1">
    <UiSkeleton v-for="index in 2" :key="index" class="h-5 w-full" />
  </div>
  <ul v-else class="flex flex-col gap-px">
    <li v-if="!folders.length" class="px-2 py-1 text-sm text-dimmed">No team folders yet</li>
    <DropTreeItem v-for="drop in folders" :key="drop.id" :drop="drop" @navigate="emit('navigate')" />
  </ul>
</template>
