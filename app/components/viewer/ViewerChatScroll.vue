<script setup lang="ts">
import { MessageScrollerViewport, useMessageScroller } from "vite-hub/ui"

const { atEnd, scrollToEnd, scrollToMessage } = useMessageScroller()
async function reveal(id: string, block: ScrollLogicalPosition) {
  scrollToMessage(id, { behavior: "instant", block })
  await nextTick()
  if (atEnd.value) scrollToEnd({ behavior: "instant" })
}
defineExpose({ atEnd, reveal, scrollToEnd: () => scrollToEnd({ behavior: "instant" }) })
</script>

<template>
  <MessageScrollerViewport><slot /></MessageScrollerViewport>
</template>
