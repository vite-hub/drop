<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { DocHeader } from "#shared/doc-header"
import type { DropDetail } from "#shared/types"

defineProps<{ header: DocHeader; drop: DropDetail }>()
const icons = {
  views: "i-mingcute-eye-2-line",
  file: "i-mingcute-file-line",
  person: "i-mingcute-user-3-line",
  folder: "i-mingcute-folder-line",
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
    <dl class="space-y-3">
      <div v-if="drop.label">
        <dt><Icon name="i-mingcute-tag-line" /> Label</dt>
        <dd><DropLabelChip :label="drop.label" /></dd>
      </div>
      <div>
        <dt><Icon name="i-mingcute-time-line" /> Updated</dt>
        <dd><RelativeTime :at="drop.updatedAt" /></dd>
      </div>
      <div v-for="fact in header.facts" :key="fact.icon">
        <dt><Icon :name="icons[fact.icon]" /> {{ fact.label }}</dt>
        <dd :title="fact.who?.tip ?? fact.parts?.map((part) => part.tip).join(', ')">
          <NuxtLink v-if="fact.folder" :to="'/drops/' + fact.folder" class="hover:underline">{{ fact.value }}</NuxtLink>
          <template v-else>{{ fact.value }}</template>
          <span v-if="fact.detail" class="text-muted"> · {{ fact.detail }}</span>
        </dd>
      </div>
    </dl>
    <ul class="mt-3 space-y-1">
      <li v-for="resource in drop.resources" :key="resource.url">
        <a :href="resource.url" class="break-all underline" target="_blank" rel="noopener noreferrer">{{
          resource.title || resource.url
        }}</a>
      </li>
      <li v-for="item in header.related" :key="item.id">
        <NuxtLink :to="'/drops/' + item.id" class="underline">{{ item.title }}</NuxtLink>
      </li>
    </ul>
  </div>
</template>

<style scoped>
dt {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
}
dd {
  margin-top: 0.125rem;
  overflow-wrap: anywhere;
}
</style>
