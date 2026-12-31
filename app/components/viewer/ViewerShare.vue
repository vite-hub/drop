<script setup lang="ts">
import type { DropDetail } from "#shared/types"

const props = defineProps<{
  drop: DropDetail
  url: string
  invoker?: HTMLElement
  reference?: HTMLElement
}>()
const emit = defineEmits<{ restoreFocus: [invoker?: HTMLElement] }>()
const open = defineModel<boolean>("open", { default: false })
const { copy, copied } = useCopy()
const { data: me } = useMe()

const access = useShareAccess(
  () => props.drop,
  () => open.value,
)

const headingId = useId()
let returnFocus: HTMLElement | undefined
function focusPanel(event: Event) {
  access.failure.value = undefined
  returnFocus =
    props.invoker ??
    props.reference?.querySelector<HTMLElement>('[data-usage="share"], [data-usage="more"]') ??
    undefined
  focusViewerPopover(event, headingId, matchMedia("(pointer: fine)").matches)
}
const focusReturn = useViewerPopoverReturn(() => emit("restoreFocus", returnFocus))
</script>

<template>
  <UiPopover
    v-model:open="open"
    :content="{
      align: 'center',
      side: 'top',
      sideOffset: 8,
      onOpenAutoFocus: focusPanel,
      ...focusReturn,
    }"
    :reference="reference"
    :ui="{
      content:
        'w-[min(24rem,calc(100vw-1rem))] max-h-[min(36rem,calc(100dvh-5rem))] overflow-y-auto overscroll-contain',
    }"
  >
    <template #content>
      <div class="p-4">
        <h2 :id="headingId" class="mb-3 text-sm font-medium text-highlighted">Share drop</h2>
        <ShareAccess :access="access" :drop="drop">
          <UiButton
            aria-live="polite"
            class="w-37 justify-center px-2 pointer-coarse:h-11"
            :icon="copied() ? 'i-mingcute-check-line' : 'i-mingcute-link-line'"
            :label="copied() ? 'Copied' : 'Copy link'"
            size="sm"
            variant="outline"
            @click="copy(url)"
          />
        </ShareAccess>
      </div>
      <ViewerInviteAgent v-if="me" :own="Boolean(drop.mine)" :url="url" />
    </template>
  </UiPopover>
</template>
