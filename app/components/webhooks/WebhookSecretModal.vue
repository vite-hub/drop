<script setup lang="ts">
const { secret, host, rotation = false } = defineProps<{ secret: string; host: string; rotation?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const notify = useNotify()
const saved = ref(false)

async function copy() {
  const written = await navigator.clipboard.writeText(secret).then(
    () => true,
    () => false,
  )
  if (written) notify.done("Secret copied")
  else notify.alert("Couldn't copy the secret", "Select it and copy it by hand.")
}
</script>

<template>
  <UiModal
    persistent
    :title="rotation ? 'Your new signing secret' : 'Your signing secret'"
    :description="`Drop signs every request to ${host} with it. You won't see it again.`"
  >
    <template #body>
      <div class="space-y-4 text-sm">
        <div class="flex gap-2">
          <UiInput
            aria-label="Signing secret"
            class="min-w-0 flex-1 font-mono"
            :model-value="secret"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UiButton color="neutral" icon="i-mingcute-copy-2-line" label="Copy" variant="outline" @click="copy" />
        </div>
        <ol class="list-decimal space-y-1.5 pl-5 text-muted">
          <li>Save the secret in your server’s secret store.</li>
          <li>
            Compute the HMAC-SHA256 of the raw request body with it and compare it with
            <code class="font-mono text-xs text-highlighted">x-hub-signature-256</code>
            (<code class="font-mono text-xs">sha256=…</code>) before trusting a request.
          </li>
          <li>
            Ignore events you’ve already processed.
            <code class="font-mono text-xs text-highlighted">x-vitehub-delivery</code> names each delivery, and the
            body's <code class="font-mono text-xs">id</code> stays the same for an event.
          </li>
          <li v-if="rotation">Check both secrets until you switch. Drop keeps signing with the old one until then.</li>
        </ol>
        <p class="text-xs text-muted">Lost it later? Rotate it from the webhook's menu.</p>
        <label class="flex items-center gap-2"> <UiCheckbox v-model="saved" /> I've stored the secret </label>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UiButton color="neutral" :disabled="!saved" label="Done" @click="emit('close')" />
      </div>
    </template>
  </UiModal>
</template>
