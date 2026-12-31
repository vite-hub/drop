<script setup lang="ts">
import { MessageScrollerViewport, useMessageScroller } from "vite-hub/ui"

const { viewport, atEnd, scrollToEnd, scrollToMessage } = useMessageScroller()
function nearEnd() {
  const node = viewport.value
  return !!node && node.scrollHeight - node.clientHeight - node.scrollTop <= 32
}
async function reveal(id: string, block: ScrollLogicalPosition) {
  scrollToMessage(id, { behavior: "instant", block })
  await nextTick()
  if (nearEnd()) scrollToEnd({ behavior: "instant" })
}
defineExpose({ atEnd, nearEnd, reveal, scrollToEnd: () => scrollToEnd({ behavior: "instant" }) })
</script>

<template>
  <MessageScrollerViewport><slot /></MessageScrollerViewport>
</template>
