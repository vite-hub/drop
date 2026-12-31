<script setup lang="ts">
import { CommentTrigger } from "vite-hub/ui"

const on = defineModel<boolean>("on", { required: true })
const { chat = undefined } = defineProps<{
  chat?: boolean
  hideTrigger?: boolean
  iconOnly?: boolean
  shortcut?: string
  count: number
  unseen?: number
  waiting?: number
  reference?: HTMLElement
  listOpen: boolean
  listId?: string
  canUseMode: boolean
  pins?: boolean
  pinsShown?: boolean
}>()
const emit = defineEmits<{ toggle: []; pins: [] }>()
</script>

<template>
  <div
    class="comment-track @max-3xl/review-dock:contents flex shrink-0 items-center gap-0.5 rounded-lg"
    role="group"
    aria-label="Comments"
  >
    <UiTooltip
      v-if="pins"
      :text="pinsShown ? 'Hide comments' : 'Show comments'"
      :content="{ side: 'top', sideOffset: 8 }"
    >
      <button
        :aria-label="pinsShown ? 'Hide comments' : 'Show comments'"
        :aria-pressed="!pinsShown"
        data-usage="pins"
        class="grid size-7 shrink-0 place-items-center rounded-md text-toned transition-colors hover:bg-elevated hover:text-highlighted active:scale-96 motion-reduce:active:scale-100 pointer-coarse:ml-0"
        type="button"
        @click="emit('pins')"
      >
        <Icon :name="pinsShown ? 'i-mingcute-eye-line' : 'i-mingcute-eye-close-line'" class="size-3.5" />
      </button>
    </UiTooltip>
    <UiTooltip
      v-if="chat !== undefined && !hideTrigger"
      :disabled="!iconOnly"
      text="Chat"
      :kbds="shortcut ? [shortcut] : undefined"
      :content="{ side: 'top', sideOffset: 8 }"
    >
      <button
        aria-controls="drop-review"
        :aria-expanded="chat"
        :aria-keyshortcuts="shortcut"
        :aria-label="unseen ? `Chat, ${unseen} unread` : 'Chat'"
        class="relative shrink-0"
        :data-chosen="chat || undefined"
        data-review-trigger
        data-usage="comments"
        type="button"
        @click="emit('toggle')"
      >
        <Icon name="i-mingcute-chat-1-line" /><span v-if="!iconOnly">Chat</span>
        <span v-if="unseen" class="size-1.5 rounded-full bg-info" />
      </button>
    </UiTooltip>
    <UiTooltip
      v-else-if="!hideTrigger"
      :text="on ? 'Stop commenting' : canUseMode ? 'Comment on the page' : 'Show comments'"
      :kbds="shortcut ? [shortcut] : undefined"
      :content="{ side: 'top', sideOffset: 8 }"
    >
      <CommentTrigger
        :active="canUseMode ? on : listOpen"
        :count="count"
        :unseen="unseen"
        :aria-controls="canUseMode ? undefined : listId"
        :aria-expanded="canUseMode ? undefined : listOpen"
        :aria-keyshortcuts="shortcut"
        :icon-only="iconOnly && !pins"
        class="shrink-0"
        data-review-trigger
        data-usage="comments"
        @click="emit('toggle')"
      >
        <template v-if="pins" #icon><span hidden /></template>
        <template #count><span hidden /></template>
      </CommentTrigger>
    </UiTooltip>
    <LazyCommentsRecovery v-if="waiting" :reference="reference">
      <UiTooltip text="Show what wasn't sent" :content="{ side: 'top', sideOffset: 8 }">
        <button
          :aria-label="`${waiting} not sent`"
          class="-ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium tabular-nums transition-colors hover:bg-elevated active:scale-96 motion-reduce:active:scale-100"
          data-waiting
          type="button"
        >
          <Icon name="i-mingcute-time-line" class="size-3.5" />{{ waiting }}
        </button>
      </UiTooltip>
    </LazyCommentsRecovery>
    <span class="sr-only" role="status">{{ waiting ? `${waiting} not sent` : "" }}</span>
  </div>
</template>

<style scoped>
/* A faint track behind the buttons. A hovered button adds the pill's 8% on top, so it still shows. */
.comment-track:not(:has(button)) {
  display: none;
}
.comment-track {
  background: rgb(255 255 255 / 7%);
}

/* Amber over the dock's toned buttons (ViewerReviewDock), on hover too: what wasn't sent. */
.comment-track button[data-waiting]:not([aria-expanded="true"]) {
  color: var(--ui-warning);
}

.comment-track :deep([data-unseen]) {
  display: none;
}
</style>
