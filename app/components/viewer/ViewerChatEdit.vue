<script setup lang="ts">
import { CommentComposer } from "vite-hub/ui"
import { MAX_ANSWER_TEXT } from "#shared/schemas"
import type { DropPickMessage } from "#shared/types"

const { message, busy = false } = defineProps<{ message: DropPickMessage; busy?: boolean }>()
const emit = defineEmits<{ save: [body: string, mentions: string[]]; cancel: [] }>()
const { people, user, users } = injectDropComments()!
const body = ref(message.body)
const mentions = ref([...(message.mentions ?? [])])
const known = computed(() => [
  ...Object.entries(message.mentionNames ?? {}).map(([id, name]) => ({ id, name, username: name })),
  ...people.value,
])
function save(selected: string[]) {
  const same = body.value.trim() === message.body && (message.mentions ?? []).join() === selected.join()
  if (same) return emit("cancel")
  emit("save", body.value, selected)
}
</script>

<template>
  <div class="flex flex-col items-start gap-1.5">
    <CommentComposer
      v-if="message.body"
      v-model="body"
      v-model:mentions="mentions"
      class="w-full"
      :busy="busy"
      :guard="false"
      label="Edit your message"
      :maxlength="MAX_ANSWER_TEXT"
      :people="known"
      :user="user"
      :users="users"
      variant="edit"
      @cancel="emit('cancel')"
      @submit="save($event.mentions)"
    />
    <div v-if="!body.trim()" class="flex gap-1.5">
      <UiButton label="Delete message" size="xs" color="error" :disabled="busy" @click="emit('save', '', [])" />
      <UiButton v-if="!message.body" label="Cancel" size="xs" variant="ghost" @click="emit('cancel')" />
    </div>
  </div>
</template>
