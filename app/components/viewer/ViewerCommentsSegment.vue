<script setup lang="ts">
const on = defineModel<boolean>("on", { required: true })
defineProps<{
  count: number
  unseen?: number
  waiting?: number
  reference?: HTMLElement
  listOpen: boolean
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
    <UTooltip
      :text="on ? 'Stop commenting' : canUseMode ? 'Comment on the page' : 'Show comments'"
      :kbds="['C']"
      :content="{ side: 'top', sideOffset: 8 }"
    >
      <button
        :aria-controls="canUseMode ? undefined : 'drop-comments'"
        aria-keyshortcuts="C"
        :aria-label="
          ['Comments', count ? `${count} open` : '', unseen && !on ? `${unseen} new since you last looked` : '']
            .filter(Boolean)
            .join(', ')
        "
        :aria-pressed="canUseMode ? on : undefined"
        :aria-expanded="canUseMode ? undefined : listOpen"
        class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-toned transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
        :class="on && 'bg-inverted text-inverted hover:bg-inverted hover:text-inverted'"
        data-review-trigger
        data-usage="comments"
        type="button"
        @click="emit('toggle')"
      >
        <UIcon :name="COMMENT_ICON" class="size-3.5" />
        <span data-review-label>Comments</span>
        <span
          v-if="count"
          data-review-label
          class="rounded px-1 text-[10px] leading-[17px] tabular-nums"
          :class="on ? 'bg-[color-mix(in_oklab,currentColor_12%,transparent)]' : 'bg-elevated'"
          >{{ count }}</span
        >
        <span
          v-if="unseen && !on"
          data-review-label
          data-unseen
          class="rounded bg-primary px-1 text-[10px] leading-[17px] text-inverted tabular-nums"
          >{{ unseen }} new</span
        >
      </button>
    </UTooltip>
    <CommentsRecovery v-if="waiting" :reference="reference">
      <UTooltip text="Show what wasn't sent" :content="{ side: 'top', sideOffset: 8 }">
        <button
          :aria-label="`${waiting} not sent`"
          class="-ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium tabular-nums transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
          data-waiting
          type="button"
        >
          <UIcon name="i-mingcute-time-line" class="size-3.5" />{{ waiting }}
        </button>
      </UTooltip>
    </CommentsRecovery>
    <span class="sr-only" role="status">{{ waiting ? `${waiting} not sent` : "" }}</span>
    <UTooltip v-if="pins" text="Hide comments" :content="{ side: 'top', sideOffset: 8 }">
      <button
        aria-label="Hide comments"
        :aria-pressed="!pinsShown"
        data-usage="pins"
        class="-ml-1 grid size-7 shrink-0 place-items-center rounded-md text-toned transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100 pointer-coarse:ml-0"
        type="button"
        @click="emit('pins')"
      >
        <UIcon :name="pinsShown ? 'i-mingcute-eye-line' : 'i-mingcute-eye-close-line'" class="size-3.5" />
      </button>
    </UTooltip>
    <slot name="tools" />
  </div>
</template>

<style scoped>
/* A faint track behind the buttons. A hovered button adds the pill's 8% on top, so it still shows. */
.comment-track {
  background: rgb(255 255 255 / 7%);
}

/* Amber over the dock's toned buttons (ViewerReviewDock), on hover too: what wasn't sent. */
.comment-track button[data-waiting]:not([aria-expanded="true"]) {
  color: var(--ui-warning);
}
</style>
