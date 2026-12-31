<script setup lang="ts">
const { item, jumps = false } = defineProps<{ item: ChatItem; jumps?: boolean }>()
</script>

<template>
  <component
    :is="jumps ? 'button' : 'div'"
    class="quote"
    :title="jumps ? 'Go to the message' : undefined"
    :type="jumps ? 'button' : undefined"
  >
    <ViewerChatFace class="size-4! text-[10px]! [&_span]:text-[7px]" :speaker="item.from" />
    <b class="truncate font-semibold">{{ item.mine ? "You" : item.from.name }}</b>
    <span class="text">{{ chatText(item) }}</span>
  </component>
</template>

<style scoped>
.quote {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: 2px 7px;
  align-items: center;
  min-width: 0;
  padding: 8px 10px 8px 8px;
  border-radius: 10px;
  background: var(--ui-bg);
  box-shadow: inset 0 0 0 1px var(--ui-border);
  font-size: 13px;
  line-height: 18px;
  text-align: left;
}
button.quote:hover {
  background: var(--ui-bg-elevated);
}
button.quote:active {
  scale: 0.98;
}
button.quote:focus-visible {
  outline: 2px solid var(--ui-border-inverted);
  outline-offset: 1px;
}
.text {
  grid-column: 2;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--quote-lines, 2);
  color: var(--ui-text-toned);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
</style>
