<script setup lang="ts">
import { isPublic, LINK_LABELS, type Share, SHARE_LABELS } from "#shared/share"
import type { DropDetail } from "#shared/types"

const { drop } = defineProps<{ drop: DropDetail; saving: boolean; failure?: string }>()
const emit = defineEmits<{ pick: [next?: Share] }>()
const { data: me } = useMe()
const hintId = useId()
const permsId = useId()

const own = computed<Share>(() => drop.ownShare ?? drop.share)
const forTeam = computed(() => me.value?.mode === "team" || Boolean(drop.team))
const all = computed(() => shareItems(me.value, drop))
const choices = computed(() => all.value.filter((item) => !item.disabled || item.value === own.value))
const noPublic = computed(() => all.value.find((item) => item.value === "public" && item.disabled)?.description)
const withTeam = computed(() => choices.value.some(({ value }) => value === "team"))
const items = computed(() =>
  withTeam.value
    ? choices.value
    : choices.value.map((item) => ({ ...item, label: LINK_LABELS[item.value] ?? item.label })),
)

const explainLink = computed(() => !withTeam.value && choices.value.some((item) => isPublic(item.value)))
</script>

<template>
  <div>
    <p v-if="drop.isOwner && explainLink" :id="permsId" class="mb-2 text-sm text-muted">
      Options other than Restricted are public to anyone with the link. Editing requires sign-in.
      <span v-if="drop.shareReview">Public access requires admin approval.</span>
    </p>
    <UiSegmented
      v-if="drop.isOwner"
      aria-label="Who can open it"
      :aria-busy="saving"
      :aria-describedby="explainLink ? `${permsId} ${hintId}` : hintId"
      :columns="withTeam ? 3 : undefined"
      :items="items"
      manual
      :model-value="own"
      @update:model-value="emit('pick', $event)"
    />
    <p v-else class="text-sm font-medium text-highlighted">
      {{ drop.shareReview ? (forTeam ? "Team access" : "Restricted") : SHARE_LABELS[drop.share] }}
    </p>
    <div class="mt-3 flex min-h-9.5 items-center justify-between gap-4">
      <div :id="hintId" class="min-w-0 space-y-1 text-[13px]/4.5 text-pretty text-muted" role="status">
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
          <p>{{ forTeam ? "The team can still open this drop." : "Only the owner and admins can open this drop." }}</p>
        </template>
        <p v-else>{{ shareHint(drop.share, drop.kind) }}</p>
        <p v-if="drop.sharedFrom && drop.isOwner">Move this drop to the top level to remove folder access.</p>
        <p v-if="noPublic && drop.isOwner && !isPublic(own)">{{ noPublic }}</p>
      </div>
      <slot />
    </div>
    <span class="sr-only" role="status">{{ saving ? "Saving access…" : "" }}</span>
    <p v-if="failure" class="mt-3 flex items-start gap-1.5 text-sm wrap-anywhere text-error" role="alert">
      <Icon name="i-mingcute-warning-line" class="mt-0.5 size-4 shrink-0" />
      Couldn’t save access. {{ failure }}
    </p>
  </div>
</template>
