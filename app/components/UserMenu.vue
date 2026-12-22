<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"

const { compact = false } = defineProps<{ compact?: boolean }>()
const trigger = useTemplateRef<HTMLButtonElement>("trigger")
defineExpose({ focus: () => trigger.value?.focus({ preventScroll: true }) })

const leave = useSignOut()
const { data: me } = useMe()
const shortcutsOpen = useShortcutsOpen()
const usernameOpen = ref(false)
const openLinksInApp = useOpenLinksInApp()
const appWindow = useMediaQuery(APP_WINDOW)
const appLinks = computed(() => appWindow.value && opensAppLinks())
function returnToMenu(event: Event) {
  event.preventDefault()
  trigger.value?.focus({ preventScroll: true })
}

const items = computed<DropdownMenuItem[][]>(() => [
  [{ type: "label", slot: "account" as const }],
  [
    { label: "Theme", slot: "theme" as const, onSelect: (event: Event) => event.preventDefault() },
    ...(appLinks.value
      ? [{ label: "Open links in the app", slot: "links" as const, onSelect: (event: Event) => event.preventDefault() }]
      : []),
  ],
  [
    { label: "Edit username", icon: "i-mingcute-user-3-line", onSelect: () => (usernameOpen.value = true) },
    { label: "Developers", icon: "i-mingcute-code-line", to: WEBHOOKS_PATH },
    {
      label: "Keyboard shortcuts",
      icon: "i-mingcute-keyboard-line",
      kbds: ["?"],
      onSelect: () => (shortcutsOpen.value = true),
    },
  ],
  [{ label: "Sign out", icon: "i-mingcute-exit-line", onSelect: () => void leave() }],
])
const roleLabel = computed(() => ({ admin: "Admin", editor: "Editor", member: "Member" })[me.value?.role ?? "member"])
</script>

<template>
  <UiDropdownMenu
    :items="items"
    :content="
      compact ? { side: 'bottom', align: 'end', sideOffset: 6 } : { side: 'top', align: 'start', sideOffset: 6 }
    "
    :ui="{ content: compact ? 'w-60' : 'w-(--reka-dropdown-menu-trigger-width) min-w-52' }"
  >
    <button
      ref="trigger"
      class="flex cursor-pointer items-center rounded-md transition-colors"
      :class="
        compact
          ? 'size-8 justify-center hover:bg-elevated data-[state=open]:bg-elevated'
          : 'h-12 w-full gap-2 px-2 text-left hover:bg-accented/60 data-[state=open]:bg-accented'
      "
      type="button"
    >
      <UiAvatar
        :alt="me?.name ?? 'You'"
        aria-hidden="true"
        :class="compact ? 'rounded-md' : 'rounded-lg'"
        :src="me?.image ?? undefined"
        :size="compact ? 'xs' : 'md'"
      />
      <template v-if="!compact">
        <span class="min-w-0 flex-1 leading-tight">
          <span class="block truncate text-sm font-medium text-highlighted">{{ me?.name ?? "You" }}</span>
          <span class="block truncate text-xs text-muted">{{ roleLabel }}</span>
        </span>
        <Icon name="i-mingcute-selector-vertical-line" class="size-4 shrink-0 text-dimmed" />
      </template>
      <span class="sr-only">Account menu</span>
    </button>

    <template #account>
      <div class="flex min-w-0 items-center gap-2.5 py-0.5">
        <UiAvatar
          :alt="me?.name ?? 'You'"
          aria-hidden="true"
          class="rounded-lg"
          :src="me?.image ?? undefined"
          size="md"
        />
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-highlighted">{{ me?.name }}</p>
          <p v-if="me?.username" class="truncate text-xs font-normal text-muted">@{{ me.username }}</p>
          <p class="truncate text-xs font-normal text-muted">{{ me?.email }}</p>
        </div>
      </div>
    </template>

    <template #theme>
      <div class="flex w-full items-center justify-between gap-3">
        <span>Theme</span>
        <UiColorModeSwitch size="sm" @click.stop />
      </div>
    </template>

    <template #links>
      <div class="flex w-full items-center justify-between gap-3">
        <span>Open links in the app</span>
        <UiSwitch v-model="openLinksInApp" aria-label="Open links in the app" size="sm" @click.stop />
      </div>
    </template>
  </UiDropdownMenu>
  <LazyUsernameDialog v-if="usernameOpen && me" v-model:open="usernameOpen" @close-auto-focus="returnToMenu" />
</template>
