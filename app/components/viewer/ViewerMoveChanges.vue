<script setup lang="ts">
import type { MoveChange } from "movemode/change"
import { changeVerbs } from "#shared/move-changes"

defineProps<{ changes: MoveChange[] }>()
</script>

<template>
  <ul class="space-y-0.5 text-xs text-muted" data-move-changes>
    <li v-for="(change, index) in changes" :key="index" class="flex items-baseline gap-1.5">
      <span
        class="grid size-4 shrink-0 place-items-center self-center rounded-full bg-info text-2xs leading-none font-semibold text-(--info-foreground) tabular-nums"
        >{{ index + 1 }}</span
      >
      <span class="min-w-0 truncate text-default">{{ change.target.label }}</span>
      <span class="shrink-0">{{ changeVerbs(change) }}</span>
    </li>
  </ul>
</template>
