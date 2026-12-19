<script setup lang="ts">
import type { NuxtError } from "#app"
import { errorAgentPrompt, errorPage, errorReportDetails } from "#shared/error-page"
import { contentUnavailableIcon } from "#shared/content-unavailable"
import "../shared/content-unavailable.css"

const props = defineProps<{ error: NuxtError }>()
const url = useRequestURL()
const { pathname: path, search } = url
const here = `${path.startsWith("//") ? `/.${path}` : path}${search}`
const target = path.match(/^\/[df]\/[^/]+/)?.[0] ?? ""
const online = useOnline()
const { data: me } = useMe()
const { data: method } = useSignInMethod()
const code = computed(() => apiFailureDetails(props.error).code)
const page = computed(() =>
  errorPage({ status: props.error.status, message: props.error.message }, here, {
    online: online.value,
    signedIn: Boolean(me.value),
    authProxy: Boolean(method.value?.proxy),
  }),
)
const report = computed(() => ({
  path: "/report",
  query: {
    target,
    details: errorReportDetails(page.value, {
      id: target.split("/")[2],
      message: props.error.message,
      code: code.value,
      at: new Date().toISOString(),
    }),
  },
}))
const prompt = () =>
  errorAgentPrompt(page.value, {
    url: url.href,
    message: props.error.message,
    code: code.value,
    at: new Date().toISOString(),
  })
const details = computed(() =>
  [
    ["Status", props.error.status ? `HTTP ${props.error.status}` : ""],
    ["Code", code.value ?? ""],
    ["Message", props.error.message?.slice(0, 300) ?? ""],
    ["Page", here],
  ].filter(([, value]) => value),
)
const retrying = ref(false)
function retry() {
  retrying.value = true
  window.location.reload()
}
</script>
<template>
  <NuxtLayout>
    <div class="content-unavailable min-h-dvh">
      <div class="content-unavailable-panel">
        <NuxtLink to="/" class="content-unavailable-brand"><DropMark class="content-unavailable-mark" />Drop</NuxtLink>
        <section class="content-unavailable-card" aria-labelledby="error-title" role="alert">
          <span class="content-unavailable-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="contentUnavailableIcon(page.reason === 'signed-out' ? 403 : 500)" />
            </svg>
          </span>
          <h1 id="error-title" class="content-unavailable-title">{{ page.title }}</h1>
          <p class="content-unavailable-description">{{ page.description }}</p>
          <nav class="content-unavailable-actions" aria-label="Recovery">
            <button
              v-if="page.action.kind === 'retry'"
              type="button"
              class="content-unavailable-action"
              :disabled="retrying"
              @click="retry"
            >
              {{ retrying ? "Trying again…" : page.action.label }}
            </button>
            <NuxtLink v-else class="content-unavailable-action" :to="page.action.to" external>{{
              page.action.label
            }}</NuxtLink>
            <NuxtLink
              v-if="page.secondary"
              class="content-unavailable-action content-unavailable-action-secondary"
              :to="page.secondary.to"
              >{{ page.secondary.label }}</NuxtLink
            >
          </nav>
          <details class="content-unavailable-details">
            <summary>Error details</summary>
            <dl>
              <template v-for="[name, value] in details" :key="name">
                <dt>{{ name }}</dt>
                <dd>{{ value }}</dd>
              </template>
            </dl>
          </details>
        </section>
        <p v-if="target" class="content-unavailable-footer">
          <DropCopyButton
            class="content-unavailable-copy"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-mingcute-copy-2-line"
            label="Copy for your agent"
            :value="prompt"
          />
          <NuxtLink class="content-unavailable-report" aria-label="Report this link" :to="report">Report</NuxtLink>
        </p>
      </div>
    </div>
  </NuxtLayout>
</template>
