<script setup lang="ts">
import { MarkdownDocument } from "@comark/vue"
import type { MarkdownDocument as Document } from "comark"

const { release } = defineProps<{
  release: { meta: { stem: string }; data: { title?: unknown; demo?: unknown }; nodes: Document["nodes"] }
  expanded?: boolean
}>()
const sections = computed(() => releaseSections(release.nodes))
</script>

<template>
  <h2 class="mt-2 mb-3 text-xl font-semibold tracking-tight text-balance text-highlighted">
    {{ release.data.title }}
  </h2>
  <MarkdownDocument :value="{ nodes: sections.lead }" class="docs-prose docs-markdown" />
  <DocsReleasePill v-if="release.data.demo === 'pill'" />
  <details v-if="sections.more.length" :open="expanded" class="mt-3">
    <summary class="w-fit cursor-pointer py-2 text-sm font-medium text-muted hover:text-highlighted">
      More in v{{ release.meta.stem }}
    </summary>
    <MarkdownDocument :value="{ nodes: sections.more }" class="docs-prose docs-markdown mt-2" />
  </details>
  <MarkdownDocument
    v-if="sections.upgrade.length"
    :value="{ nodes: sections.upgrade }"
    class="docs-prose docs-markdown mt-3"
  />
</template>
