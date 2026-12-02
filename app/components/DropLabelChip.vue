<script setup lang="ts">
import { labelStyle } from "#shared/label-tones"
import type { DropLabel } from "#shared/types"

const props = defineProps<{ label: DropLabel; bare?: boolean }>()
const style = computed(() => labelStyle(props.label.color))
const failed = ref(false)
watch(
  () => props.label.icon,
  () => (failed.value = false),
)
</script>

<template>
  <span class="label-chip" :data-bare="bare || undefined" :style="style" :title="label.name">
    <img
      v-if="label.icon && !failed"
      alt=""
      class="label-mark"
      decoding="async"
      referrerpolicy="no-referrer"
      :src="label.icon"
      @error="failed = true"
    />
    <span v-else aria-hidden="true" class="label-mark label-tile">{{
      label.name.trim()[0]?.toUpperCase() ?? "?"
    }}</span>
    <span class="label-id">{{ label.id }}</span>
  </span>
</template>

<style scoped>
.label-chip {
  display: inline-flex;
  height: 22px;
  flex: none;
  align-items: center;
  gap: 5px;
  border-radius: 6px;
  padding: 0 7px 0 4px;
  background: var(--c-bg);
  box-shadow: inset 0 0 0 1px var(--c-line);
  color: var(--c-fg);
  white-space: nowrap;
  vertical-align: middle;
}

.label-chip[data-bare] {
  background: transparent;
  box-shadow: none;
  padding: 0;
}

:global(.dark) .label-chip {
  background: var(--c-dbg);
  box-shadow: inset 0 0 0 1px var(--c-dline);
  color: var(--c-dfg);
}

:global(.dark) .label-chip[data-bare] {
  background: transparent;
  box-shadow: none;
}

.label-mark {
  width: 14px;
  height: 14px;
  flex: none;
  border-radius: 3px;
  object-fit: cover;
}

.label-tile {
  display: grid;
  place-items: center;
  background: var(--c-ic);
  color: #fff;
  font:
    700 9px/1 ui-sans-serif,
    system-ui,
    sans-serif;
}

.label-id {
  font:
    600 12px/1 ui-monospace,
    "SF Mono",
    Menlo,
    monospace;
  letter-spacing: -0.01em;
}
</style>
