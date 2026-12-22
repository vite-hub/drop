<script setup lang="ts">
import { onScopeDispose, shallowRef } from "vue"
import { browser } from "wxt/browser"
import { send, type Requests } from "../lib/messages"

const emit = defineEmits<{ close: [] }>()
const progress = shallowRef<Requests["capture.progress"][1]>()
let revision = 0

async function refresh() {
  const request = ++revision
  const next = await send("capture.progress", {}).catch(() => null)
  if (request !== revision) return
  if (!next) return emit("close")
  progress.value = next
}

function changed(message: unknown) {
  if (message && typeof message === "object" && "type" in message && message.type === "capture.changed") void refresh()
}
browser.runtime.onMessage.addListener(changed)
onScopeDispose(() => {
  revision++
  browser.runtime.onMessage.removeListener(changed)
})
void refresh()
</script>

<template>
  <div v-if="progress" @keydown.esc.stop="emit('close')">
    <header>
      <strong role="status">
        <span v-if="progress.running">Exploring… </span>
        {{ progress.titles.length }} {{ progress.titles.length === 1 ? "screen" : "screens" }} captured
      </strong>
      <button type="button" aria-label="Close progress" title="Close progress" @click="emit('close')">×</button>
    </header>
    <ol aria-label="Captured screens">
      <li v-for="(title, i) in progress.titles.toReversed()" :key="progress.titles.length - i" :title="title">
        <span>{{ progress.titles.length - i }}</span>{{ title || "Untitled" }}
      </li>
    </ol>
    <p v-if="progress.error" role="alert">{{ progress.error }}</p>
    <p v-if="progress.missing">
      {{ progress.missing }} {{ progress.missing === 1 ? "file is" : "files are" }} missing.
    </p>
    <p>Open Drop to {{ progress.running ? "stop exploring" : "add screens or save" }}.</p>
  </div>
</template>
