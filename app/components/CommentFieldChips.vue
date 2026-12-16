<script setup lang="ts">
import type { FieldValues } from "#shared/comment-fields"

defineProps<{ fields: FieldValues }>()
const siteFields = injectSiteCommentFields()
const shown = (value: FieldValues[string]) => (value === true ? "Yes" : value === false ? "No" : String(value))
</script>

<template>
  <span class="flex w-full flex-wrap gap-1" data-comment-field-chips>
    <span
      v-for="(value, name) in fields"
      :key="name"
      class="min-w-0 rounded-full border border-default px-1.5 text-xs text-muted [overflow-wrap:anywhere]"
    >
      {{ siteFields?.title(name) ?? name }} <b class="font-semibold text-default">{{ shown(value) }}</b>
    </span>
  </span>
</template>
