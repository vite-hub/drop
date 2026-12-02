<script setup lang="ts">
import type { CommentMessage } from "vite-hub/comments/client"

const props = defineProps<{ message: Pick<CommentMessage, "author" | "mentions"> }>()

const { data: me } = useMe()
const shown = computed(() => {
  const viewer = me.value
  return Boolean(
    viewer &&
    !viewer.mentionEmail &&
    props.message.author.id === viewer.id &&
    props.message.mentions.some((id) => id !== viewer.id),
  )
})
</script>

<template>
  <p v-if="shown" class="mt-1 text-xs text-muted">Mentions don't send email on this Drop.</p>
</template>
