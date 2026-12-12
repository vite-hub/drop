<script setup lang="ts">
import "#shared/comment-activity.css"
defineProps<{ label?: string }>()
</script>

<template>
  <span class="inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-medium text-muted">
    {{ label }}<span aria-hidden="true" class="drop-dots" :class="{ compact: !label }"><i /><i /><i /></span>
  </span>
</template>
