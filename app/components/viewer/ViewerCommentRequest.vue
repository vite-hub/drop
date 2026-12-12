<script setup lang="ts">
const { drop } = injectDrop()!
const notify = useNotify()
const sending = ref(false)

async function request() {
  const current = drop.data.value
  if (sending.value || current?.commentRequest !== "available") return
  sending.value = true
  try {
    await $fetch("/api/inbox/access", { method: "POST", body: { action: "request", dropId: current.id } })
    if (drop.data.value?.id === current.id) drop.data.value = { ...drop.data.value, commentRequest: "pending" }
  } catch (error) {
    notify.fail("Couldn't request comment access", error)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div v-if="drop.data.value?.commentRequest" class="flex items-center justify-between gap-2 p-2 text-xs text-muted">
    <span>View only</span>
    <span v-if="drop.data.value.commentRequest === 'pending'" role="status">Request sent</span>
    <UButton
      v-else
      color="neutral"
      label="Request to comment"
      :loading="sending"
      size="sm"
      variant="outline"
      @click="request"
    />
  </div>
</template>
