<script setup lang="ts">
const props = defineProps<{ restoreFocus: () => void }>()
const { version, releaseTitle, unread } = useReleaseNotice()
const showRelease = useReleaseDialog()
const trigger = useTemplateRef<HTMLButtonElement>("trigger")

function openRelease() {
  void showRelease(() => {
    if (trigger.value) trigger.value.focus({ preventScroll: true })
    else props.restoreFocus()
  })
}
</script>

<template>
  <UiTooltip v-if="unread" :text="releaseTitle">
    <button
      ref="trigger"
      type="button"
      class="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-highlighted transition-colors outline-none hover:bg-accented/60 focus-visible:ring-2 focus-visible:ring-(--ring)"
      @click="openRelease"
    >
      <span class="relative shrink-0">
        <Icon name="i-mingcute-gift-line" class="block size-4" />
        <span class="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-info ring-2 ring-(--ui-bg-muted)" />
      </span>
      <span class="truncate">What's new</span>
      <span class="ml-auto shrink-0 text-xs font-normal text-dimmed">v{{ version }}</span>
    </button>
  </UiTooltip>
</template>
