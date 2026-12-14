<script setup lang="ts">
import type { NuxtError } from "#app"
const props = defineProps<{ error: NuxtError }>()
const { pathname: path, search } = useRequestURL()
const retryPath = `${path.startsWith("//") ? `/.${path}` : path}${search}`
const target = path.startsWith("/f/") || path.startsWith("/d/") ? path : ""
const missing = computed(() => props.error.status === 404)

function retry() {
  window.location.reload()
}
</script>
<template>
  <NuxtLayout
    ><div class="grid min-h-dvh place-items-center px-6 text-center">
      <div class="space-y-4">
        <h1 class="text-xl font-semibold">
          {{ missing ? "This content is unavailable." : "Could not open this page." }}
        </h1>
        <div class="flex justify-center gap-3">
          <UiButton v-if="!missing" :to="retryPath" external label="Try again" @click.prevent="retry" /><UiButton
            to="/"
            label="Home"
            variant="outline"
          /><UiButton v-if="target" :to="{ path: '/report', query: { target } }" label="Report" variant="ghost" />
        </div>
      </div></div
  ></NuxtLayout>
</template>
