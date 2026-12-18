<script setup lang="ts">
import { commentDelivery, type CommentsOutboxEntry } from "vite-hub/comments/client"

const props = defineProps<{ reference?: HTMLElement }>()
const { entries, heldIds, retry, discard, clock } = useCommentsOutbox()
const { open } = useCommentsRecovery()
const route = useRoute()
const second = useIdleClock(() => !props.reference && entries.value.length > 0)
const delivery = computed(() => clock(second.value.getTime()))
const count = computed(() => entries.value.length + heldIds.value.length)
const visible = computed(
  () => props.reference || open.value || heldIds.value.length || troubleCount(entries.value, delivery.value),
)
const signIn = computed(() => heldIds.value.length || entries.value.some((entry) => entry.error?.status === 401))
const canSend = computed(() => entries.value.some((entry) => entry.error?.status !== 401))
const sending = computed(() => entries.value.some((entry) => entry.status === "sending"))
const unavailable = (entry: CommentsOutboxEntry) => entry.error?.status === 403 || entry.error?.status === 404
const lineOf = (entry: CommentsOutboxEntry) => deliveryLine(commentDelivery(entry), 0, Infinity)
const urls = fileUrls()
const recoverable = computed(() => (open.value ? entries.value.filter(unavailable) : []))
watch(recoverable, (saved) => urls.keep(fileKeys(saved)))
onScopeDispose(urls.clear)
const files = (entry: CommentsOutboxEntry) =>
  fileKeys([entry]).map((key, index) => {
    const file = entry.files[index]!
    return {
      key,
      name: file instanceof File && file.name ? file.name : `Image ${index + 1}`,
      url: urls.urlOf(key, file),
    }
  })
const notice = computed(() => {
  if (!delivery.value.online) return "Offline. Your comments are saved in this browser."
  if (entries.value.some((entry) => entry.error?.status === 402))
    return "Plan limit reached. Your comments are saved here."
  if (entries.value.some(unavailable)) return "A drop no longer accepts comments."
  if (entries.value.some((entry) => entry.status === "failed")) return "Check the original thread for details."
})
const headingId = useId()
const focusReturn = useViewerPopoverReturn(() => {
  props.reference?.querySelector<HTMLElement>("[data-waiting]")?.focus({ preventScroll: true })
})
useEventListener("blur", () => {
  if (document.activeElement instanceof HTMLIFrameElement) open.value = false
})
watch(
  () => route.fullPath,
  () => (open.value = false),
)
onScopeDispose(() => (open.value = false))
</script>

<template>
  <UiPopover
    v-if="visible"
    v-model:open="open"
    :reference="reference"
    :content="{
      side: 'top',
      onOpenAutoFocus: (event) => focusViewerPopover(event, headingId),
      ...(reference && focusReturn),
    }"
    :ui="{
      content:
        'z-[70] flex max-h-[min(60dvh,var(--reka-popover-content-available-height))] w-[min(30rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-[12px] shadow-md motion-reduce:animate-none',
    }"
  >
    <slot>
      <UiButton
        class="fixed bottom-3 left-3 z-40 shadow-sm pointer-coarse:min-h-11"
        icon="i-mingcute-time-line"
        :label="`Unsent comments (${count})`"
        size="sm"
        variant="outline"
      />
    </slot>
    <template #content>
      <div class="flex shrink-0 items-center gap-2 py-1.5 pr-1.5 pl-3">
        <h2 :id="headingId" class="min-w-0 flex-1 text-[13px] font-medium text-highlighted">Unsent comments</h2>
        <UiButton
          v-if="signIn"
          :to="{ path: '/signin', query: { redirect: route.path } }"
          class="pointer-coarse:min-h-11"
          label="Sign in to send"
          size="xs"
        />
        <UiButton
          v-if="canSend"
          class="pointer-coarse:min-h-11"
          label="Send all"
          :disabled="!delivery.online"
          :loading="sending"
          size="xs"
          @click="retry()"
        />
        <UiButton
          aria-label="Collapse unsent comments"
          class="pointer-coarse:size-11 pointer-coarse:justify-center"
          icon="i-mingcute-down-line"
          size="xs"
          variant="ghost"
          @click="open = false"
        />
      </div>
      <ul v-if="entries.length" class="divide-y divide-default overflow-y-auto overscroll-contain px-3">
        <li v-for="entry in entries" :key="entry.id" class="py-2 text-[13px]/5 whitespace-pre-wrap wrap-anywhere">
          {{ entry.input.body || (entry.files.length ? "Image" : "Comment") }}
          <details v-if="open && unavailable(entry)" class="mt-1 text-xs text-muted">
            <summary class="cursor-pointer">Recover draft</summary>
            <div class="mt-1 flex flex-wrap items-center gap-x-3">
              <a
                v-for="file in files(entry)"
                :key="file.key"
                class="text-primary underline"
                :href="file.url"
                :download="file.name"
                >{{ file.name }}</a
              >
              <UiButton label="Discard draft" size="xs" variant="ghost" @click="discard(entry.id)" />
            </div>
          </details>
          <div v-else-if="entry.status !== 'sending'" class="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
            <span v-if="entry.status === 'failed'" class="text-pretty text-error">{{ lineOf(entry)?.text }}</span>
            <UiButton class="p-0" label="Discard" size="xs" variant="link" @click="discard(entry.id)" />
          </div>
        </li>
      </ul>
      <p v-if="notice" class="shrink-0 px-3 pb-2.5 text-xs text-pretty text-muted" role="status">{{ notice }}</p>
    </template>
  </UiPopover>
</template>
