<script setup lang="ts">
import { CommentReply } from "vite-hub/ui"
import type { CommentMessage, CommentThread } from "vite-hub/comments/client"
import type { DropComment } from "#shared/types"

const props = defineProps<{ comments: DropComment[] }>()
const state = injectDrop()!
const dropComments = injectDropComments()!
const { user, people, attachmentUrl } = dropComments

type Entry = { thread: CommentThread; comment: DropComment; message: CommentMessage; first: boolean }
const entries = computed<Entry[]>(() =>
  props.comments.flatMap((comment) => {
    const thread = dropComments.thread(comment)
    return thread.messages.map((message, index) => ({ thread, comment, message, first: index === 0 }))
  }),
)
const can = (action: "edit" | "delete", entry: Entry) =>
  dropComments.can(action, { thread: entry.thread, message: entry.message })
const edit = (entry: Entry) => (messageId: string, body: string, mentions: string[]) =>
  dropComments.edit(entry.comment.id, messageId, body, mentions)
const remove = (entry: Entry) => async () => {
  if (entry.first && !entry.comment.replies.length) await state.removeComment(entry.comment.id)
  else if (!entry.first) await state.removeReply(entry.comment.id, entry.message.id)
}
</script>

<template>
  <li
    v-for="entry in entries"
    :key="entry.message.id"
    :data-resolved="entry.comment.resolved || undefined"
    class="data-resolved:opacity-60"
  >
    <CommentReply
      :attachment-url="attachmentUrl"
      :deletable="can('delete', entry) && !(entry.first && entry.comment.replies.length)"
      :editable="can('edit', entry)"
      :message="entry.message"
      :people="people"
      size="sm"
      :user="user"
      :on-delete="remove(entry)"
      :on-edit="edit(entry)"
    >
      <template #footer="{ message }">
        <ViewerMentionNote :message="message" />
      </template>
      <template #status="{ message, delivery }">
        <ViewerDeliveryStatus :delivery="delivery" :message="message" />
      </template>
    </CommentReply>
  </li>
</template>
