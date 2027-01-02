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
  else notify.alert("Couldn't copy secret", "Select and copy it manually.")
}
</script>

<template>
  <UiModal
    persistent
    :title="rotation ? 'New signing secret' : 'Signing secret'"
    :description="`Signs every request to ${host}. Shown once.`"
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
          <li>Store this secret in your server’s secret store.</li>
          <li>
            Verify <code class="font-mono text-xs text-highlighted">x-hub-signature-256</code> (<code
              class="font-mono text-xs"
              >sha256=…</code
            >) against the HMAC-SHA256 of the raw body before trusting a request.
          </li>
          <li>
            Ignore events you’ve already processed.
            <code class="font-mono text-xs text-highlighted">x-vitehub-delivery</code> names each delivery, and the
            body's <code class="font-mono text-xs">id</code> stays the same for an event.
          </li>
          <li v-if="rotation">Accept both secrets until you switch. Drop still signs with the old one.</li>
        </ol>
        <p class="text-xs text-muted">Lost it? Rotate it from the webhook menu.</p>
        <label class="flex items-center gap-2"> <UiCheckbox v-model="saved" /> I've saved the secret </label>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UiButton color="neutral" :disabled="!saved" label="Done" @click="emit('close')" />
      </div>
    </template>
  </UiModal>
</template>
