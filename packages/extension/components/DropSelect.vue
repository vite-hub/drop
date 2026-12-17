<script setup lang="ts">
import type { DropState } from "../lib/messages"
import { hostOf } from "../lib/page"

defineProps<{ drops: DropState[]; inherit?: string }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <select
    v-model="model"
    class="h-9 min-w-0 cursor-pointer truncate rounded-md bg-default px-2 text-sm text-highlighted ring ring-default ring-inset focus-visible:outline-2 focus-visible:outline-inverted disabled:opacity-50"
  >
    <option v-if="inherit" value="">{{ inherit }}</option>
    <option v-for="{ drop } in drops" :key="drop" :value="drop">{{ hostOf(drop) }}</option>
  </select>
</template>
