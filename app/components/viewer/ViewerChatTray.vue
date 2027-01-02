<script setup lang="ts">
const { mode, tools, pen, marks, moves, finishing, news, thread } = defineProps<{
  mode?: PickMode
  tools: readonly PickMode[]
  pen: MarkPen
  marks: number
  moves: { undo: boolean; redo: boolean }
  finishing: boolean
  news?: { count: number; threads: number; open: () => void }
  thread?: { done: boolean }
}>()
const emit = defineEmits<{
  mode: [mode: PickMode]
  color: [color: MarkColor]
  undo: []
  redo: []
  done: []
  reset: []
  finish: [done: boolean]
}>()

const all = {
  box: { label: "Box", icon: "i-mingcute-scan-line", key: "C" },
  draw: { label: "Draw", icon: "i-mingcute-signature-line", key: "B" },
  design: { label: "Design", icon: "i-mingcute-pencil-ruler-line", key: "M" },
} satisfies Record<PickMode, { label: string; icon: string; key: string }>
const inks = ["pink", "amber", "blue"] as const satisfies readonly MarkColor[]
const newsLabel = computed(() => {
  if (!news?.count) return undefined
  const replies = news.count === 1 ? "1 new reply" : `${news.count} new replies`
  return `${replies} in ${news.threads === 1 ? "a thread" : `${news.threads} threads`}`
})
const changed = computed(() => (mode === "draw" ? marks > 0 : mode === "design" && moves.undo))
</script>

<template>
  <div aria-label="Point at the page" class="tray" :data-on="mode" role="group">
    <button
      v-for="id in tools"
      :key="id"
      :aria-keyshortcuts="all[id].key"
      :aria-label="all[id].label"
      :aria-pressed="mode === id"
      class="mode"
      :title="`${all[id].label} (${all[id].key})`"
      type="button"
      @click="emit('mode', id)"
    >
      <Icon aria-hidden="true" :name="all[id].icon" /><span>{{ all[id].label }}</span>
    </button>
    <span v-if="mode === 'box'" class="hint">Click or drag on the page</span>
    <span v-else-if="mode === 'design' && !moves.undo && !moves.redo" class="hint">Click what to change</span>
    <span v-else-if="mode" class="end">
      <template v-if="mode === 'draw'">
        <button
          v-for="ink in inks"
          :key="ink"
          :aria-label="`${ink[0]!.toUpperCase()}${ink.slice(1)} ink`"
          :aria-pressed="pen.color === ink"
          class="ink"
          :style="{ '--ink': MARK_COLORS[ink] }"
          type="button"
          @click="emit('color', ink)"
        />
      </template>
      <button aria-label="Undo" :disabled="!changed" title="Undo" type="button" @click="emit('undo')">
        <Icon aria-hidden="true" name="i-mingcute-back-line" />
      </button>
      <button
        v-if="mode === 'design'"
        aria-label="Redo"
        :disabled="!moves.redo"
        title="Redo"
        type="button"
        @click="emit('redo')"
      >
        <Icon aria-hidden="true" name="i-mingcute-forward-line" />
      </button>
      <button class="mode" :disabled="!changed || finishing" type="button" @click="emit('done')">Attach</button>
    </span>
    <button v-else-if="moves.undo" class="mode reset" type="button" @click="emit('reset')">Reset design</button>
    <button
      v-if="!mode && news && newsLabel"
      :aria-label="newsLabel"
      class="mode news"
      :title="newsLabel"
      type="button"
      @click="news.open()"
    >
      <Icon aria-hidden="true" name="i-mingcute-message-4-line" />{{ news.count }} new
    </button>
    <button
      v-else-if="!mode && thread"
      class="mode finish"
      :title="thread.done ? 'Open this thread again' : 'Close this thread and take it off the page'"
      type="button"
      @click="emit('finish', !thread.done)"
    >
      <Icon aria-hidden="true" :name="thread.done ? 'i-mingcute-back-line' : 'i-mingcute-check-line'" />{{
        thread.done ? "Reopen" : "Mark as done"
      }}
    </button>
  </div>
</template>

<style scoped>
/* It comes out from behind the message box, which covers its bottom 14px. */
.tray {
  --icon: 24px;
  container-type: inline-size;
  display: flex;
  gap: 2px;
  align-items: center;
  height: 39px;
  margin: 0 22px -14px;
  padding: 2px 3px 15px;
  border: 1px solid var(--ui-border);
  border-radius: 10px 10px 0 0;
  background: light-dark(oklch(0.993 0 0), var(--ui-bg-muted));
  color: var(--ui-text-muted);
  font-size: 11.5px;
  font-weight: 500;
}
button {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
}
button::after {
  content: "";
  position: absolute;
  inset: -5px 0 -3px;
}
button :deep(.iconify) {
  width: 12px;
  height: 12px;
}
@media (hover: hover) {
  button:hover:not(:disabled) {
    background: light-dark(rgb(0 0 0 / 0.025), rgb(255 255 255 / 0.045));
    color: var(--ui-text-highlighted);
  }
}
button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
button:focus-visible {
  outline: 2px solid var(--ui-border-inverted);
}
.mode {
  display: flex;
  gap: 4px;
  width: auto;
  padding: 0 6px 0 5px;
}
.mode[aria-pressed="true"] {
  background: light-dark(oklch(0.965 0 0), oklch(0.26 0 0));
  color: var(--ui-text-highlighted);
}
.tray[data-on] .mode[aria-pressed="false"] {
  justify-content: center;
  width: 22px;
  padding: 0;
}
.tray[data-on] .mode[aria-pressed="false"] > span {
  display: none;
}
.hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  padding: 0 6px;
  font-weight: 400;
  text-align: end;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.end {
  display: flex;
  gap: 1px;
  align-items: center;
}
.end,
.reset,
.news,
.finish {
  margin-inline-start: auto;
}
.reset + :is(.news, .finish) {
  margin-inline-start: 0;
}
button.news,
button.news:hover {
  color: var(--ui-info);
  font-variant-numeric: tabular-nums;
}
button.news:hover {
  background: color-mix(in oklab, var(--ui-info) 10%, transparent);
}
@container (width < 318px) {
  .tray:has(.finish) .mode:not(.finish, .reset) {
    justify-content: center;
    width: var(--icon);
    padding: 0;
  }
  .tray:has(.finish) .mode:not(.finish, .reset) > span {
    display: none;
  }
}
@container (width < 275px) {
  .tray:has(.news) .mode:not(.news, .reset) {
    padding: 0 4px;
  }
  .tray:has(.news) .mode:not(.news, .reset) > span {
    display: none;
  }
}
.ink::before {
  content: "";
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--ink);
}
.ink[aria-pressed="true"]::before {
  box-shadow:
    0 0 0 2px var(--ui-bg),
    0 0 0 3.5px var(--ui-text-highlighted);
}
@media (pointer: coarse) {
  .tray {
    --icon: 36px;
    height: 58px;
    padding-bottom: 17px;
  }
  button {
    width: 36px;
    height: 36px;
  }
  .mode {
    padding: 0 9px 0 8px;
  }
  .tray[data-on] .mode[aria-pressed="false"] {
    width: 36px;
  }
}
</style>
