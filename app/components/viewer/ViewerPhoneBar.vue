<script setup lang="ts">
defineProps<{ count: number; open: boolean; quiet?: boolean }>()
const emit = defineEmits<{ more: []; draftChange: [id: string, pending: boolean] }>()
const { data: me } = useMe()
</script>

<template>
  <div class="flex items-end justify-end gap-2" data-phone-bar>
    <UiAvatar v-show="!quiet" :alt="me?.name" class="mb-2.5 size-8 shrink-0 text-xs" :src="me?.image ?? undefined" />
    <ViewerPageComposer
      v-show="!quiet"
      class="min-w-0 flex-1 rounded-[22px] bg-elevated"
      @draft-change="(id, pending) => emit('draftChange', id, pending)"
    />
    <button
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="count ? `More, ${count} open ${count === 1 ? 'comment' : 'comments'}` : 'More'"
      class="relative mb-[3px] grid size-11 shrink-0 place-items-center rounded-full text-toned outline-none focus-visible:ring-2 focus-visible:ring-inverted active:bg-elevated"
      data-usage="more"
      type="button"
      @click="emit('more')"
    >
      <Icon class="size-5" name="i-mingcute-more-1-fill" />
      <span
        v-if="count"
        aria-hidden="true"
        class="absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-inverted px-1 text-[10px] font-medium text-inverted tabular-nums"
        >{{ count }}</span
      >
    </button>
  </div>
</template>
