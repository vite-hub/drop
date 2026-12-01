<script setup lang="ts">
import { CommentComposer, type CommentComposerSubmit } from "vite-hub/ui"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"
import type { ViewerQueue } from "~/composables/useViewerQueue"

const props = defineProps<{ queue: ViewerQueue; canDecide: boolean; canComment: boolean }>()
const queue = props.queue
const { user, users } = injectDropComments()!
const task = queue.task
const decided = computed(() => (task.value ? queue.decision(task.value) : undefined))

const body = ref("")
const files = ref<File[]>([])
const mentions = ref<string[]>([])
const error = ref<string>()
const busy = ref(false)
watch(body, () => (error.value = undefined))
watchEffect(() => (queue.notesUnsent.value = busy.value || Boolean(body.value.trim()) || files.value.length > 0))
onBeforeUnmount(() => (queue.notesUnsent.value = false))
async function send(sent: CommentComposerSubmit) {
  busy.value = true
  const result = await queue.note(sent.body, sent.files, sent.mentions)
  busy.value = false
  if ("error" in result) return void (error.value = result.error)
  body.value = ""
  files.value = []
  mentions.value = []
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <section v-if="task" aria-labelledby="queue-decision" class="border-b border-default px-4 py-3">
      <h2 id="queue-decision" class="mb-2 text-[13px] font-medium text-muted">Decision</h2>
      <div class="flex flex-col gap-0.5" role="group" aria-labelledby="queue-decision">
        <button
          v-for="(option, index) in task.options"
          :key="index"
          class="flex items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm ring-inset hover:bg-elevated aria-pressed:bg-elevated aria-pressed:font-medium disabled:pointer-events-none disabled:opacity-60 data-match:ring-1 data-match:ring-(--ui-border-accented)"
          :aria-pressed="decided?.kind === 'option' && decided.key === String(index + 1)"
          :data-match="queue.match.value === String(index + 1) || undefined"
          :disabled="!canDecide"
          type="button"
          @click="queue.pick(String(index + 1))"
        >
          <span
            class="mt-px inline-grid size-5 shrink-0 place-items-center rounded font-mono text-[11px]"
            :class="
              decided?.kind === 'option' && decided.key === String(index + 1)
                ? 'bg-inverted text-inverted'
                : 'bg-elevated text-muted'
            "
          >
            <UIcon
              v-if="decided?.kind === 'option' && decided.key === String(index + 1)"
              name="i-mingcute-check-line"
              class="size-3"
            />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <span class="line-clamp-2 min-w-0">{{ option }}</span>
        </button>
        <button
          class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-elevated aria-pressed:bg-elevated aria-pressed:font-medium disabled:pointer-events-none disabled:opacity-60"
          :aria-pressed="decided?.kind === 'done'"
          :disabled="!canDecide"
          type="button"
          @click="queue.done()"
        >
          <span
            class="inline-grid size-5 shrink-0 place-items-center rounded"
            :class="decided?.kind === 'done' ? 'bg-inverted text-inverted' : 'bg-elevated text-muted'"
          >
            <UIcon name="i-mingcute-check-line" class="size-3" />
          </span>
          Done
        </button>
      </div>
      <p v-if="!canDecide" class="mt-2 text-xs text-muted">Sign in to keep decisions.</p>
      <UButton
        v-else-if="decided && decided.kind !== 'open'"
        class="mt-1"
        color="neutral"
        label="Clear decision"
        size="xs"
        variant="link"
        @click="queue.clear()"
      />
    </section>

    <section aria-labelledby="queue-notes" class="flex min-h-0 flex-1 flex-col px-4 py-3">
      <h2 id="queue-notes" class="text-[13px] font-medium text-muted">Notes for the agent</h2>
      <p class="mt-0.5 text-xs text-dimmed">Anything not about one task. The agent reads them with the queue.</p>
      <ol v-if="queue.notes.value.length" class="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
        <ViewerQueueMessages :comments="queue.notes.value" />
      </ol>
      <div v-if="canComment" class="mt-3 pointer-coarse:[&_textarea]:text-base" data-queue-notes data-comment-editor>
        <CommentComposer
          v-model="body"
          v-model:files="files"
          v-model:mentions="mentions"
          :accept="COMMENT_IMAGE_TYPES.join(',')"
          :autofocus="false"
          :busy="busy"
          :error="error"
          :guard="false"
          layout="box"
          placeholder="Write a note…"
          size="sm"
          :user="user"
          :users="users"
          @submit="send"
          @keydown.esc="($event.target as HTMLElement).blur()"
        />
      </div>
    </section>
  </div>
</template>
