<script setup lang="ts">
import { MessageScrollerViewport, useMessageScroller } from "vite-hub/ui"

const { viewport, atEnd, scrollToEnd, scrollToMessage } = useMessageScroller()
function nearEnd() {
  const node = viewport.value
  return !!node && node.clientHeight > 0 && node.scrollHeight - node.clientHeight - node.scrollTop <= 32
}
async function reveal(id: string, block: ScrollLogicalPosition) {
  scrollToMessage(id, { behavior: "instant", block })
  await nextTick()
  if (nearEnd()) scrollToEnd({ behavior: "instant" })
}
function visibleMessages() {
  const node = viewport.value
  const ids = new Set<string>()
  if (!node) return ids
  const bounds = node.getBoundingClientRect()
  for (const message of node.querySelectorAll<HTMLElement>("[data-message]")) {
    const rect = message.getBoundingClientRect()
    if (rect.bottom > bounds.top && rect.top < bounds.bottom) ids.add(message.dataset.message!)
  }
  return ids
}
defineExpose({ visibleMessages, atEnd, nearEnd, reveal, scrollToEnd: () => scrollToEnd({ behavior: "instant" }) })
</script>

<template>
  <MessageScrollerViewport><slot /></MessageScrollerViewport>
</template>
