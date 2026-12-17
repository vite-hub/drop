<script setup lang="ts">
import { LINK_EMBED_ALLOW, LINK_EMBED_MIN_HEIGHT, linkEmbedUrl, readLinkEmbed } from "#shared/link-embed"

const { session } = defineProps<{ session: string }>()
const emit = defineEmits<{ gone: [] }>()
const { everyplaceOrigin } = useRuntimeConfig().public
const frame = useTemplateRef<HTMLIFrameElement>("frame")
const height = ref(LINK_EMBED_MIN_HEIGHT)

useEventListener("message", (event: MessageEvent) => {
  const message = readLinkEmbed(event, { origin: everyplaceOrigin, frame: frame.value?.contentWindow })
  if (!message) return
  height.value = message.height
  if (message.state === "gone") emit("gone")
})
</script>

<template>
  <div class="shrink-0 border-t border-default" :style="{ height: `${height}px` }">
    <iframe
      ref="frame"
      :allow="LINK_EMBED_ALLOW"
      class="block size-full border-0"
      referrerpolicy="origin"
      :src="linkEmbedUrl(everyplaceOrigin, session)"
      title="Live view of the session"
    />
  </div>
</template>
