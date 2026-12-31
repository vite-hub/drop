<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { DocHeaderFact } from "#shared/doc-header"
import type { DropDetail } from "#shared/types"

defineProps<{ facts: DocHeaderFact[]; related: { id: string; title: string }[]; drop: DropDetail }>()
const icons = {
  views: "i-mingcute-eye-2-line",
  file: "i-mingcute-file-line",
  person: "i-mingcute-user-3-line",
  folder: "i-mingcute-folder-line",
}
const partIcons = {
  person: "i-mingcute-user-3-line",
  anonymous: "i-mingcute-incognito-mode-line",
  agent: "i-mingcute-sparkles-line",
}
</script>

<template>
  <div class="text-sm">
    <dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5">
      <template v-if="drop.label">
        <dt><Icon name="i-mingcute-tag-line" /> Label</dt>
        <dd><DropLabelChip :label="drop.label" /></dd>
      </template>
      <dt><Icon name="i-mingcute-calendar-line" /> Updated</dt>
      <dd><RelativeTime :at="drop.updatedAt" /></dd>
      <template v-for="fact in facts" :key="fact.icon">
        <dt><Icon :name="icons[fact.icon]" /> {{ fact.label }}</dt>
        <dd :title="fact.who?.tip">
          <UiAvatar v-if="fact.who" :alt="fact.value" size="3xs" :src="fact.who.image ?? undefined" />
          <NuxtLink v-if="fact.folder" :to="'/drops/' + fact.folder" class="hover:underline">{{ fact.value }}</NuxtLink>
          <span v-else>{{ fact.value }}</span>
          <span v-if="fact.detail" class="text-muted">· {{ fact.detail }}</span>
          <template v-if="fact.who?.agent">
            <span class="text-muted">·</span>
            <img alt="" class="size-4 rounded-full bg-white" :src="fact.who.agent.logo" />
            <span>{{ fact.who.agent.label }}</span>
          </template>
          <span
            v-for="part in fact.parts"
            :key="part.icon"
            :aria-label="part.tip"
            class="flex items-center gap-1 text-muted tabular-nums"
            role="img"
            :title="part.tip"
            ><Icon class="size-3.5" :name="partIcons[part.icon]" />{{ part.n }}</span
          >
        </dd>
      </template>
    </dl>
    <ul v-if="drop.resources?.length || related.length" class="mt-3 space-y-1">
      <li v-for="resource in drop.resources" :key="resource.url">
        <a :href="resource.url" class="break-all underline" target="_blank" rel="noopener noreferrer">{{
          resource.title || resource.url
        }}</a>
      </li>
      <li v-for="item in related" :key="item.id">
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
  height: 1.25rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
}
dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.125rem 0.375rem;
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
