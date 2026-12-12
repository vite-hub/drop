<script setup lang="ts">
const props = defineProps<{ reference?: HTMLElement }>()
const { entries, heldIds, retry, clock } = useCommentsOutbox()
const { open } = useCommentsRecovery()
const route = useRoute()
const second = useIdleClock(() => !props.reference && entries.value.length > 0)
const delivery = computed(() => clock(second.value.getTime()))
const count = computed(() => entries.value.length + heldIds.value.length)
const visible = computed(
  () => props.reference || open.value || heldIds.value.length || troubleCount(entries.value, delivery.value),
)
const signIn = computed(() => heldIds.value.length || entries.value.some((entry) => entry.error?.status === 401))
const sending = computed(() => entries.value.some((entry) => entry.status === "sending"))
const notice = computed(() => {
  if (!delivery.value.online) return "Offline. Your comments are saved in this browser."
  if (entries.value.some((entry) => entry.error?.status === 402))
    return "Plan limit reached. Your comments are saved here."
  if (entries.value.some((entry) => entry.error?.status === 403 || entry.error?.status === 404))
    return "A drop no longer accepts comments."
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
  <UPopover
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
      <UButton
        class="fixed bottom-3 left-3 z-40 shadow-sm pointer-coarse:min-h-11"
        color="neutral"
        icon="i-mingcute-time-line"
        :label="`Unsent comments (${count})`"
        size="sm"
        variant="outline"
      />
    </slot>
    <template #content>
      <div class="flex shrink-0 items-center gap-2 py-1.5 pr-1.5 pl-3">
        <h2 :id="headingId" class="min-w-0 flex-1 text-[13px] font-medium text-highlighted">Unsent comments</h2>
        <UButton
          v-if="signIn"
          :to="{ path: '/signin', query: { redirect: route.path } }"
          class="pointer-coarse:min-h-11"
          color="neutral"
          label="Sign in to send"
          size="xs"
        />
        <UButton
          v-else
          class="pointer-coarse:min-h-11"
          color="neutral"
          label="Send all"
          :disabled="!delivery.online"
          :loading="sending"
          loading-auto
          size="xs"
          @click="retry()"
        />
        <UButton
          aria-label="Collapse unsent comments"
          class="pointer-coarse:size-11 pointer-coarse:justify-center"
          color="neutral"
          icon="i-mingcute-down-line"
          size="xs"
          variant="ghost"
          @click="open = false"
        />
      </div>
      <ul v-if="entries.length" class="divide-y divide-default overflow-y-auto overscroll-contain px-3">
        <li v-for="entry in entries" :key="entry.id" class="py-2 text-[13px]/5 whitespace-pre-wrap wrap-anywhere">
          {{ entry.input.body || (entry.files.length ? "Image" : "Comment") }}
        </li>
      </ul>
      <p v-if="notice" class="shrink-0 px-3 pb-2.5 text-xs text-pretty text-muted" role="status">{{ notice }}</p>
    </template>
  </UPopover>
</template>
