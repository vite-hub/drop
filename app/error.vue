<script setup lang="ts">
import type { NuxtError } from "#app"

defineProps<{ error: NuxtError }>()
const reload = () => window.location.reload()
const ErrorFallback = defineComponent({
  setup() {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false
    return () =>
      h("div", { class: "grid min-h-dvh place-items-center px-6 text-center" }, [
        h("div", { class: "space-y-4" }, [
          h(
            "h1",
            { class: "text-xl font-semibold tracking-tight" },
            offline ? "You're offline" : "Could not open this page.",
          ),
          h("div", { class: "flex justify-center gap-3" }, [
            h("button", { type: "button", class: "underline", onClick: reload }, "Try again"),
            h("a", { href: "/", class: "underline" }, "Home"),
          ]),
        ]),
      ])
  },
})
const AsyncErrorView = defineAsyncComponent({
  loader: () => import("~/components/ErrorView.vue"),
  errorComponent: ErrorFallback,
})
</script>
<template>
  <NuxtLayout>
    <AsyncErrorView :error="error" />
  </NuxtLayout>
</template>
