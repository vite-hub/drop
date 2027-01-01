<script setup lang="ts">
import { QuestionMarkdown } from "~/components/viewer/question-markdown"

defineProps<{ body: string; baseUrl?: string }>()
</script>

<template>
  <QuestionMarkdown :body="body" :base-url="baseUrl" class="message-markdown" />
</template>

<style scoped>
.message-markdown {
  overflow-wrap: break-word;
}
.message-markdown :deep(* + :is(p, pre, blockquote, ul, ol, h1, h2, h3, h4, h5, h6, hr, table)) {
  margin-block-start: 0.75em;
}
.message-markdown :deep(:is(h1, h2, h3, h4, h5, h6, strong, th)) {
  color: var(--ui-text-highlighted);
  font-weight: 600;
}
.message-markdown :deep(a) {
  text-decoration: underline;
  text-underline-offset: 2px;
}
.message-markdown :deep(:is(ul, ol)) {
  list-style: decimal;
  padding-inline-start: 1.5em;
}
.message-markdown :deep(ul) {
  list-style-type: disc;
}
.message-markdown :deep(li + li) {
  margin-block-start: 0.25em;
}
.message-markdown :deep(blockquote) {
  border-inline-start: 2px solid var(--ui-border-accented);
  padding-inline-start: 0.75em;
}
.message-markdown :deep(pre) {
  white-space: pre-wrap;
}
.message-markdown :deep(hr) {
  border-color: var(--ui-border);
}
.message-markdown :deep(table) {
  display: block;
  overflow-x: auto;
}
.message-markdown :deep(:is(th, td)) {
  border-block-end: 1px solid var(--ui-border);
  min-width: 5rem;
  overflow-wrap: normal;
  padding: 0.375em 1em 0.375em 0;
  text-align: start;
  vertical-align: top;
}
</style>
