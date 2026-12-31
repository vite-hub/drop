<script setup lang="ts">
import type { Share } from "#shared/share"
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

const { setShare } = useDropActions()
const notify = useNotify()
const saving = ref(false)
const failure = ref<string>()
let active = true
onBeforeUnmount(() => {
  active = false
})

async function pick(next?: Share) {
  if (!next || saving.value || next === (props.drop.ownShare ?? props.drop.share)) return
  failure.value = undefined
  saving.value = true
  await setShare(props.drop, next, (error) => {
    if (active && open.value) failure.value = notify.problem(error, "Couldn't change sharing")
    else notify.fail("Couldn't change sharing", error)
  })
  saving.value = false
}

const headingId = useId()
let returnFocus: HTMLElement | undefined
function focusPanel(event: Event) {
  failure.value = undefined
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
        <ShareAccess :drop="drop" :saving="saving" :failure="failure" @pick="pick">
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
