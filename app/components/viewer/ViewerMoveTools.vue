<script setup lang="ts">
const { undo, redo, finishing } = defineProps<{ undo: boolean; redo: boolean; finishing: boolean }>()
const emit = defineEmits<{ undo: []; redo: []; cancel: []; done: [] }>()
</script>

<template>
  <div aria-label="Move elements" class="flex items-center gap-0.5" data-move-tools role="group">
    <UiTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['meta', 'z']" text="Undo">
      <button
        aria-keyshortcuts="Meta+Z Control+Z"
        aria-label="Undo"
        class="grid place-items-center"
        data-icon
        :disabled="!undo"
        type="button"
        @click="emit('undo')"
      >
        <Icon aria-hidden="true" name="i-mingcute-back-2-line" />
      </button>
    </UiTooltip>
    <UiTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="['meta', 'shift', 'z']" text="Redo">
      <button
        aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
        aria-label="Redo"
        class="grid place-items-center"
        data-icon
        :disabled="!redo"
        type="button"
        @click="emit('redo')"
      >
        <Icon aria-hidden="true" name="i-mingcute-forward-2-line" />
      </button>
    </UiTooltip>
    <UiButton label="Cancel" size="xs" variant="ghost" @click="emit('cancel')" />
    <UiButton
      aria-keyshortcuts="Meta+Enter Control+Enter"
      data-review-primary
      :disabled="!undo"
      label="Done"
      :loading="finishing"
      size="xs"
      @click="emit('done')"
    />
  </div>
</template>
