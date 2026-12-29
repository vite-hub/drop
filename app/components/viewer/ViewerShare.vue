<script setup lang="ts">
import { type Share, SHARE_LABELS } from "#shared/share"
import type { DropDetail } from "#shared/types"

const props = defineProps<{
  drop: DropDetail
  url: string
  invoker?: HTMLElement
  reference?: HTMLElement
}>()
const emit = defineEmits<{ restoreFocus: [invoker?: HTMLElement] }>()
const open = defineModel<boolean>("open", { default: false })
const { setShare } = useDropActions()
const { copy, copied } = useCopy()
const { data: me } = useMe()
const hintId = useId()
const own = computed<Share>(() => props.drop.ownShare ?? props.drop.share)
const choices = computed(() => shareItems(me.value, props.drop))
const forTeam = computed(() => me.value?.mode === "team" || Boolean(props.drop.team))

const saving = ref(false)
const notify = useNotify()
const failure = ref<string>()
let active = true
onBeforeUnmount(() => {
  active = false
})

async function pick(next: Share) {
  if (saving.value || next === own.value) return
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
        'w-[min(23rem,calc(100vw-1rem))] max-h-[min(36rem,calc(100dvh-5rem))] overflow-y-auto overscroll-contain rounded-[12px]',
    }"
  >
    <template #content>
      <div class="flex flex-col gap-3 p-4">
        <div class="flex items-center justify-between gap-2">
          <h2 :id="headingId" class="text-sm text-muted">Share drop</h2>
          <span class="ms-auto text-xs text-muted" role="status">{{ saving ? "Saving access…" : "" }}</span>
          <UiButton
            aria-label="Close sharing"
            class="-mr-1 pointer-coarse:size-11 hover:bg-inverted/8 active:bg-inverted/12"
            icon="i-mingcute-close-line"
            size="xs"
            variant="ghost"
            @click="open = false"
          />
        </div>
        <div class="flex items-center gap-2">
          <div class="flex min-w-0 flex-1">
            <UiSelect
              v-if="drop.isOwner"
              aria-label="Who can open it"
              class="-ml-2 h-auto max-w-full py-0.5 ps-2 pe-7 text-start font-medium before:absolute before:inset-x-0 before:-inset-y-1 *:whitespace-normal pointer-coarse:min-h-11"
              :content="{ align: 'start' }"
              :aria-busy="saving"
              :aria-describedby="hintId"
              :items="choices"
              :model-value="own"
              size="sm"
              :ui="{
                content: 'w-[min(21rem,calc(100vw-2rem))]',
                itemLeadingIcon: 'hidden',
                itemLabel: 'text-sm font-medium',
                itemDescription: 'text-xs whitespace-normal',
                trailingIcon: 'text-muted',
              }"
              variant="ghost"
              @update:model-value="pick"
            />
            <span v-else class="text-sm font-medium text-highlighted">
              {{ drop.shareReview ? (forTeam ? "Team access" : "Restricted") : SHARE_LABELS[drop.share] }}
            </span>
          </div>
          <UiButton
            aria-live="polite"
            class="min-w-25 shrink-0 justify-center pointer-coarse:h-11"
            :label="copied() ? 'Copied' : 'Copy link'"
            size="sm"
            variant="outline"
            @click="copy(url)"
          />
        </div>
        <div :id="hintId" class="space-y-1 text-sm text-pretty text-muted" role="status">
          <template v-if="drop.sharedFrom">
            <p v-if="drop.shareReview" class="wrap-anywhere">In the folder “{{ drop.sharedFrom.title }}”</p>
            <p v-else-if="drop.isOwner" class="wrap-anywhere font-medium text-highlighted">
              {{ SHARE_LABELS[drop.share] }} via {{ drop.sharedFrom.title }}
            </p>
            <p v-else class="wrap-anywhere">Shared via {{ drop.sharedFrom.title }}</p>
          </template>
          <template v-if="drop.shareReview">
            <p class="font-medium text-highlighted">
              {{ drop.shareReview === "pending" ? "Public link awaiting admin approval" : "Public link rejected" }}
            </p>
            <p>
              {{ forTeam ? "The team can still open this drop." : "Only the owner and admins can open this drop." }}
            </p>
          </template>
          <p v-else>{{ shareHint(drop.share, drop.kind) }}</p>
          <p v-if="drop.sharedFrom && drop.isOwner">Move this drop to the top level to remove folder access.</p>
        </div>
        <p v-if="failure" class="flex items-start gap-1.5 text-sm wrap-anywhere text-error" role="alert">
          <Icon name="i-mingcute-warning-line" class="mt-0.5 size-4 shrink-0" />
          Couldn’t save access. {{ failure }}
        </p>
      </div>
    </template>
  </UiPopover>
</template>
