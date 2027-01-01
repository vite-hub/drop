<script setup lang="ts">
import { linkSource } from "#shared/resources"
import type { DropDetail } from "#shared/types"

const props = defineProps<{ drop: DropDetail }>()
const href = computed(() => props.drop.href!)
</script>

<template>
  <div class="grid flex-1 place-items-center p-6 sm:p-10">
    <div class="w-full max-w-md rounded-xl border border-default bg-default p-6">
      <div class="flex items-center gap-2 text-sm text-muted">
        <ViewerResourceIcon :url="href" />
        <span class="truncate font-mono text-xs">{{ linkSource(href) }}</span>
      </div>
      <p class="mt-2 text-lg font-semibold tracking-tight text-pretty text-highlighted">{{ drop.title }}</p>
      <p v-if="drop.note" class="mt-1 text-sm text-pretty text-muted">{{ drop.note }}</p>
      <p class="mt-3 truncate font-mono text-xs text-dimmed" :title="href">{{ href }}</p>
      <UiButton
        class="mt-4"
        :href="href"
        icon="i-mingcute-arrow-right-up-line"
        label="Open"
        rel="noopener noreferrer"
        target="_blank"
      />
    </div>
  </div>
</template>
