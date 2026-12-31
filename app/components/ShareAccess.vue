<script setup lang="ts">
import { SHARE_LABELS } from "#shared/share"
import type { DropDetail } from "#shared/types"

const { drop, access } = defineProps<{ drop: DropDetail; access: ReturnType<typeof useShareAccess> }>()
const { own, items, withTeam, explainLink, noPublic, saving, failure, pick } = access
const { data: me } = useMe()
const hintId = useId()
const permsId = useId()
const forTeam = computed(() => me.value?.mode === "team" || Boolean(drop.team))
</script>

<template>
  <div>
    <p v-if="drop.isOwner && explainLink" :id="permsId" class="mb-2 text-sm text-muted">
      Options other than Restricted are public to anyone with the link. Editing requires sign-in.
      <span v-if="drop.shareReview">Public access requires admin approval.</span>
    </p>
    <slot v-if="drop.isOwner" name="options" :description="explainLink ? `${permsId} ${hintId}` : hintId">
      <UiSegmented
        aria-label="Who can open it"
        :aria-busy="saving"
        :aria-describedby="explainLink ? `${permsId} ${hintId}` : hintId"
        :columns="withTeam ? 3 : undefined"
        :items="items"
        manual
        :model-value="own"
        @update:model-value="pick"
      />
    </slot>
    <p v-else class="text-sm font-medium text-highlighted">
      {{ drop.shareReview ? (forTeam ? "Team access" : "Restricted") : SHARE_LABELS[drop.share] }}
    </p>
    <div class="flex items-center justify-between gap-4" :class="$slots.default ? 'mt-3 min-h-9.5' : 'mt-2'">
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
        <p v-if="noPublic && drop.isOwner">{{ noPublic }}</p>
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
