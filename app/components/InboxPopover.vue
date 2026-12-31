<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const props = defineProps<{ reference?: HTMLElement; dropId?: string; threadId?: string }>()
const route = useRoute()
const { data: me } = useMe()
const { unread: releaseUnread } = useReleaseNotice()
const inbox = useInbox()
const { refresh, setDone } = inbox
// The server renders no Inbox, and this component hydrates after the list has loaded: until then it shows none either.
const mounted = useMounted()
const items = computed(() => (mounted.value ? inbox.items.value : []))
const unread = computed(() => (mounted.value ? inbox.unread.value : 0))

const showRelease = useReleaseDialog()
const toggle = useTemplateRef<{ $el: HTMLElement }>("toggle")
const opened = ref(false)
const frameFocused = () => import.meta.client && document.activeElement instanceof HTMLIFrameElement
useEventListener("blur", () => {
  if (!opened.value) return
  requestAnimationFrame(() => {
    if (frameFocused()) opened.value = false
  })
})
function keepFrameFocus(event: Event) {
  if (frameFocused()) event.preventDefault()
}

const current = computed(() =>
  items.value.find(
    (item) =>
      props.dropId &&
      item.drop?.id === props.dropId &&
      (props.threadId ? item.threadId === props.threadId : item.kind === "review"),
  ),
)
const recent = computed(() => inboxGroups(items.value).slice(0, 4))
const shown = computed(() => Boolean(me.value) && route.path !== "/inbox")
const anyUnread = computed(() => releaseUnread.value || unread.value > 0)

function openRelease() {
  opened.value = false
  void showRelease(() => toggle.value?.$el.focus({ preventScroll: true }))
}

function open(item: InboxItem, close: () => void) {
  close()
  void navigateTo({ path: "/inbox", query: inboxQuery(item) })
}
</script>

<template>
  <InboxDone v-if="current" :item="current" :finish="setDone" />
  <Teleport v-if="opened && reference" to="body">
    <div
      aria-hidden="true"
      class="fixed inset-x-0 top-0 bottom-(--vitehub-page-bar) z-40 hidden cursor-pointer pointer-coarse:block"
      @click="opened = false"
      @touchend.prevent="opened = false"
      @touchcancel="opened = false"
    />
  </Teleport>
  <UiPopover
    v-if="shown"
    v-model:open="opened"
    :reference="reference"
    @update:open="(open) => open && refresh()"
    :content="{ side: reference ? 'top' : 'bottom', sideOffset: 10, onCloseAutoFocus: keepFrameFocus }"
    :ui="{
      content:
        'z-[70] w-96 max-w-[calc(100vw-1rem)] max-h-(--reka-popover-content-available-height) overflow-y-auto overscroll-contain p-1.5',
    }"
  >
    <template #default>
      <UiTooltip text="Inbox" :disabled="opened" :content="{ side: 'top', sideOffset: 8 }">
        <UiButton
          ref="toggle"
          :aria-label="anyUnread ? 'Inbox, unread notification' : 'Inbox'"
          class="relative size-7 shrink-0 justify-center"
          icon="i-mingcute-inbox-line"
          size="xs"
          variant="ghost"
        >
          <template v-if="anyUnread" #trailing>
            <span
              class="absolute top-1/2 left-1/2 size-1.5 translate-x-1 -translate-y-2.5 rounded-full bg-info ring-1 ring-(--ui-bg)"
            />
          </template>
        </UiButton>
      </UiTooltip>
    </template>
    <template #content="{ close }">
      <div class="flex h-8 items-center justify-between pl-2.5">
        <h2 class="text-sm font-medium text-highlighted">Inbox</h2>
      </div>
      <InboxRelease compact @open="openRelease" />
      <ul v-if="recent.length" class="flex flex-col">
        <li v-for="group in recent" :key="group.key">
          <InboxRow compact :item="group.head" :unread="group.unread > 0" @open="open(group.head, close)" />
        </li>
      </ul>
      <NuxtLink
        class="mt-1 flex h-8 items-center justify-between rounded-lg px-2.5 text-sm text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:ring-2 focus-visible:ring-inverted"
        to="/inbox"
        @click="close"
      >
        Open Inbox
        <Icon class="size-4" name="i-mingcute-arrow-right-line" />
      </NuxtLink>
    </template>
  </UiPopover>
</template>
