<script setup lang="ts">
import { daysUntil } from "#shared/expiry"
import { isPublic, type Share, SHARE_HINTS, SHARE_LABELS } from "#shared/share"
import type { DropDetail } from "#shared/types"
import type { PresencePerson } from "~/composables/usePresence"

const props = defineProps<{
  drop: DropDetail
  url: string
  people: PresencePerson[]
  invoker?: HTMLElement
  reference?: HTMLElement
}>()
const emit = defineEmits<{ restoreFocus: [invoker?: HTMLElement]; focus: [person: PresencePerson] }>()
const open = defineModel<boolean>("open", { default: false })
const showCursors = defineModel<boolean>("showCursors", { required: true })
const site = computed(() => props.drop.kind === "site")
function focus(person: PresencePerson) {
  open.value = false
  emit("focus", person)
}
const notify = useNotify()
const { setShare } = useDropActions()
const { copy, copied } = useCopy()
const { data: me } = useMe()
const shared = computed(() => props.drop.share !== "private")
const own = computed<Share>(() => props.drop.ownShare ?? props.drop.share)
const choices = computed(() => shareItems(me.value, props.drop))
const now = useRelativeNow()
const forTeam = computed(() => me.value?.mode === "team" || Boolean(props.drop.team))

const expiry = computed(() => {
  if (!isPublic(props.drop.share) || !props.drop.publicUntil) return
  const left = daysUntil(props.drop.publicUntil, now.value)
  const after = forTeam.value ? "the team" : "restricted access"
  return `Back to ${after} in ${left} ${left === 1 ? "day" : "days"}.`
})

const saving = ref(false)
async function pick(next: Share) {
  const renew = next === own.value
  if (saving.value || (renew && !isPublic(next))) return
  if (!shared.value && next !== "private") void copy(props.url)
  saving.value = true
  const done = await setShare(props.drop, next)
  saving.value = false
  if (!done) return
  now.value = Date.now()
  if (renew) notify.done("Public link renewed")
}

const headingId = useId()
let returnFocus: HTMLElement | undefined
function focusPanel(event: Event) {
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
          <h2 :id="headingId" class="text-sm font-medium text-highlighted">Share drop</h2>
          <UiButton
            aria-label="Close sharing"
            class="-mr-1 hover:bg-inverted/8 active:bg-inverted/12"
            icon="i-mingcute-close-line"
            size="xs"
            variant="ghost"
            @click="open = false"
          />
        </div>
        <div v-if="drop.canInvite || people.length" class="space-y-2 border-b border-default pb-3">
          <ViewerInvitePeople
            v-if="drop.canInvite"
            :key="drop.id"
            v-slot="{ people: access, busy, revoke }"
            :drop-id="drop.id"
          >
            <ViewerSharePeople
              :access="access"
              :busy="busy"
              :here="people"
              :site="site"
              @focus="focus"
              @revoke="revoke"
            />
          </ViewerInvitePeople>
          <ViewerSharePeople v-else :here="people" :site="site" @focus="focus" />
          <UiSwitch v-if="people.length" v-model="showCursors" class="pl-1" label="Show cursors" size="sm" />
        </div>
        <ViewerCommentRequest v-if="drop.commentRequest" class="-mx-2 -my-1" />
        <div>
          <div class="flex items-center gap-2">
            <div class="flex min-w-0 flex-1 flex-col items-start">
              <UiSelect
                v-if="drop.isOwner"
                aria-label="Who can open it"
                class="-ml-2 h-auto max-w-full py-0.5 ps-2 pe-7 text-start font-medium before:absolute before:inset-x-0 before:-inset-y-1 *:whitespace-normal pointer-coarse:before:-inset-y-2.5"
                :content="{ align: 'start' }"
                :aria-busy="saving"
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
              <span v-else class="text-sm font-medium text-highlighted">{{ SHARE_LABELS[drop.share] }}</span>
              <p v-if="!drop.sharedFrom" class="text-xs text-muted">
                {{ shared ? SHARE_HINTS[drop.share] : "Sharing this link doesn’t grant access." }}
              </p>
            </div>
            <UiButton
              aria-live="polite"
              class="min-w-22 shrink-0 justify-center pointer-coarse:h-11"
              :disabled="drop.isOwner && !shared && !drop.canInvite"
              :label="copied() ? 'Copied' : 'Copy link'"
              size="sm"
              variant="outline"
              @click="copy(url)"
            />
          </div>
          <p v-if="expiry" aria-live="polite" class="mt-1 text-xs text-muted">
            {{ expiry }}
            <button
              v-if="drop.isOwner && isPublic(own)"
              class="font-medium text-highlighted underline underline-offset-2"
              :disabled="saving"
              type="button"
              @click="pick(own)"
            >
              Renew
            </button>
          </p>
        </div>
        <p v-if="drop.sharedFrom" class="text-xs text-muted">
          Shared through {{ drop.sharedFrom.title }} ({{ SHARE_LABELS[drop.share] }}). This drop can only be shared more
          widely.
        </p>
        <div v-if="drop.shareReview" class="flex items-start gap-2.5 rounded-lg bg-elevated p-2.5">
          <Icon name="i-mingcute-time-line" class="mt-px size-4 shrink-0 text-muted" />
          <div class="min-w-0 text-xs">
            <p class="font-medium text-highlighted">
              {{ drop.shareReview === "pending" ? "Waiting for review" : "Share rejected" }}
            </p>
            <p class="text-muted">
              An admin reviews public links on this Drop. It still works for you{{ forTeam ? " and the team" : "" }}.
            </p>
          </div>
        </div>
        <ViewerInviteAgent v-if="me" :title="drop.title" :url="url" />
      </div>
    </template>
  </UiPopover>
</template>
