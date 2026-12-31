<script setup lang="ts">
import { MessageScrollerViewport, useMessageScroller } from "vite-hub/ui"

const { viewport, atEnd, scrollToEnd, scrollToMessage } = useMessageScroller()
async function reveal(id: string, block: ScrollLogicalPosition) {
  scrollToMessage(id, { behavior: "instant", block })
  await nextTick()
  const node = viewport.value
  if (node && node.scrollHeight - node.clientHeight - node.scrollTop <= 32) scrollToEnd({ behavior: "instant" })
}
defineExpose({ atEnd, reveal, scrollToEnd: () => scrollToEnd({ behavior: "instant" }) })
</script>

<template>
  <MessageScrollerViewport><slot /></MessageScrollerViewport>
</template>
