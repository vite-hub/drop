<script setup lang="ts">
import { parseYAML } from "confbox"
import { DocumentEditor, DocumentHeaderRow } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"
import { splitFrontmatter } from "#shared/frontmatter"

const props = defineProps<{
  filename: string
  source?: string
  headerHeight?: number
}>()

const fields = computed(() => {
  const yaml = splitFrontmatter(props.source ?? "").frontmatter.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
  if (!yaml) return []
  let data: unknown
  try {
    data = parseYAML(yaml)
  } catch {
    return []
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return []
  return Object.entries(data).map(([label, value]) => ({
    label,
    value: Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value),
  }))
})
const title = computed(() => fields.value.find((field) => field.label === "title")?.value)
const rows = computed(() => fields.value.filter((field) => field.label !== "title" && field.label !== "supersedes"))
</script>

<template>
  <DocumentEditor
    class="*:data-[slot=document-header]:box-border *:data-[slot=document-header]:min-h-[calc(var(--drop-head)-1.25rem)] *:data-[slot=document-header]:justify-end"
    :class="{ '**:data-[slot=document-header-top]:justify-end': !title }"
    :style="{ '--drop-head': (headerHeight ?? 0) + 'px' }"
    :title="title"
  >
    <template #eyebrow>
      <span class="text-xs text-muted">{{ filename }}</span>
    </template>
    <template #actions><slot name="actions" /></template>
    <template v-if="rows.length" #properties>
      <DocumentHeaderRow v-for="row in rows" :key="row.label" :label="row.label">{{ row.value }}</DocumentHeaderRow>
    </template>
    <slot />
  </DocumentEditor>
</template>
