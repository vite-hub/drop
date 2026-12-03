<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { DropKind, DropLabel, DropUnseen } from "#shared/types"

defineProps<{
  item: {
    kind: DropKind
    updatedAt: number
    label?: DropLabel | null
    href?: string
    thumbnail?: string
    unseen?: DropUnseen
  }
  linked: boolean
  meta: string
}>()
const unseenLabel = (unseen: DropUnseen) =>
  `${unseen.count} new ${unseen.count === 1 ? "comment" : "comments"} since you last looked, latest from ${unseen.by}`
</script>

<template>
  <span class="hidden w-24 shrink-0 sm:block">
    <DropLabelChip v-if="item.label" :label="item.label" />
  </span>
  <span class="relative grid size-7 shrink-0 place-items-center">
    <span
      v-if="item.href"
      class="grid size-full place-items-center rounded-md bg-elevated ring-1 ring-default ring-inset dark:bg-white dark:ring-0"
    >
      <ViewerResourceIcon :url="item.href" />
    </span>
    <img
      v-else-if="item.thumbnail"
      alt=""
      class="size-7 rounded-md object-cover object-top outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
      loading="lazy"
      :src="item.thumbnail"
    />
    <span
      v-else
      class="grid size-full place-items-center rounded-md bg-elevated text-muted ring-1 ring-default ring-inset"
    >
      <UIcon :name="KIND_ICONS[item.kind]" class="size-4" />
    </span>
    <span
      v-if="linked"
      aria-label="Linked from another folder"
      class="absolute -right-1 -bottom-1 grid size-3.5 place-items-center rounded-full bg-default text-muted ring-1 ring-default"
      data-linked
      title="Linked: it lives in another folder"
    >
      <UIcon name="i-mingcute-arrow-right-up-line" class="size-2.5" />
    </span>
    <span
      v-if="item.unseen"
      :aria-label="unseenLabel(item.unseen)"
      class="absolute -top-1 -right-1 min-w-3.5 rounded-full bg-primary px-1 text-center text-[9px] leading-3.5 font-semibold text-inverted tabular-nums ring-2 ring-(--ui-bg)"
      data-unseen
      :title="unseenLabel(item.unseen)"
      >{{ item.unseen.count }}</span
    >
  </span>
  <div class="min-w-0 flex-1">
    <slot />
  </div>
  <span class="hidden w-48 truncate text-xs text-muted sm:block" :title="meta">{{ meta }}</span>
  <RelativeTime format="short" class="w-24 shrink-0 text-right text-xs text-muted tabular-nums" :at="item.updatedAt" />
</template>
