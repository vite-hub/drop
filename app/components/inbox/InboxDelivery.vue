<script setup lang="ts">
import { promiseTimeout } from "@vueuse/core"
const { entries, error, retry, dismiss } = useInboxDelivery()
const failures = computed(() => entries.value.filter((entry) => entry.error || entry.paused))
function download(file: File) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  void promiseTimeout(1000).then(() => URL.revokeObjectURL(link.href))
}
</script>

<template>
  <div v-if="error || entries.length" class="max-h-48 overflow-auto border-b border-default px-4 py-2 text-sm">
    <p role="status">
      {{ error ? "Couldn't access changes saved on this device." : `${entries.length} pending on this device` }}
    </p>
    <details v-for="row in failures" :key="row.id" class="py-2">
      <summary class="cursor-pointer text-error">{{ row.error || "Sign in again to continue" }}</summary>
      <p class="whitespace-pre-wrap break-words">
        {{
          row.input.kind === "message"
            ? row.input.body.body
            : row.input.kind === "decision"
              ? row.input.answer?.text || row.input.question
              : "Inbox update"
        }}
      </p>
      <template v-if="row.input.kind === 'decision'">
        <UiButton
          v-for="file in row.input.answer?.files"
          :key="file.name"
          :label="file.name"
          variant="link"
          @click="download(file)"
        />
      </template>
      <template v-if="row.error">
        <UiButton label="Try again" size="sm" @click="retry(row.id)" />
        <UiButton label="Discard" variant="ghost" size="sm" @click="dismiss(row.id)" />
      </template>
    </details>
  </div>
</template>
