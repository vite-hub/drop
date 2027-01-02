<script setup lang="ts">
import { DAY_MS, daysUntil, purgesAt, TEMPORARY_DAYS } from "#shared/expiry"
import type { DropSummary } from "#shared/types"

const props = defineProps<{ drop: Pick<DropSummary, "expiresAt" | "trashedAt"> }>()
const now = useRelativeNow()
const badge = computed(() => {
  const { expiresAt, trashedAt } = props.drop
  if (trashedAt !== null) {
    const left = daysUntil(purgesAt(trashedAt), now.value)
    return {
      label: `Trash · ${left}d`,
      title: `In Trash. Permanently deleted in ${left} ${left === 1 ? "day" : "days"} unless restored.`,
      trashed: true,
    }
  }
  if (expiresAt === null || expiresAt - now.value > TEMPORARY_DAYS * DAY_MS) return null
  const left = daysUntil(expiresAt, now.value)
  return {
    label: `${left}d left`,
    title: `Moves to Trash in ${left} ${left === 1 ? "day" : "days"} if unopened.`,
    trashed: false,
  }
})
</script>

<template>
  <UiBadge
    v-if="badge"
    class="font-mono tabular-nums"
    :class="!badge.trashed && 'text-highlighted'"
    :color="badge.trashed ? 'error' : 'neutral'"
    :label="badge.label"
    :title="badge.title"
    :variant="badge.trashed ? 'subtle' : 'outline'"
  />
</template>
