<script setup lang="ts">
defineProps<{ reference?: HTMLElement }>()
const { releaseTitle, version, to, unread, markRead } = useReleaseNotice()
</script>

<template>
  <UPopover
    v-if="releaseTitle"
    :reference="reference"
    :content="{ side: reference ? 'top' : 'bottom', sideOffset: 10 }"
    :ui="{ content: 'w-80 max-w-[calc(100vw-1rem)] rounded-[12px] p-1.5' }"
  >
    <template #default="{ open }">
      <UTooltip text="Inbox" :disabled="open" :content="{ side: 'top', sideOffset: 8 }">
        <UButton
          :aria-label="unread ? 'Inbox, unread notification' : 'Inbox'"
          class="relative size-7 shrink-0 justify-center"
          color="neutral"
          icon="i-mingcute-inbox-line"
          size="xs"
          variant="ghost"
        >
          <template v-if="unread" #trailing>
            <span
              class="absolute top-1/2 left-1/2 size-1.5 translate-x-1 -translate-y-2.5 rounded-full bg-info ring-1 ring-(--ui-bg)"
            />
          </template>
        </UButton>
      </UTooltip>
    </template>
    <template #content="{ close }">
      <div class="flex h-8 items-center justify-between pl-2.5">
        <h2 class="text-sm font-medium text-highlighted">Inbox</h2>
        <UButton v-if="unread" color="neutral" size="xs" variant="ghost" label="Mark as read" @click="markRead" />
      </div>
      <NuxtLink
        :to="to"
        class="flex items-start gap-2.5 rounded-lg p-2.5 text-sm hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inverted"
        @click="close"
      >
        <UIcon name="i-mingcute-gift-line" class="mt-0.5 size-4 shrink-0 text-muted" />
        <span>
          <span :class="unread ? 'font-semibold text-highlighted' : 'text-toned'">Drop v{{ version }} is out</span>
          <span class="mt-0.5 block text-xs text-muted">{{ releaseTitle }}</span>
        </span>
        <span v-if="unread" class="mt-1.5 ml-auto size-1.5 shrink-0 rounded-full bg-info" />
      </NuxtLink>
    </template>
  </UPopover>
</template>
