<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const props = defineProps<{ reference?: HTMLElement; dropId?: string; threadId?: string }>()
const route = useRoute()
const { data: me } = useMe()
const { unread: releaseUnread } = useReleaseNotice()
const { items, unread, refresh, setDone } = useInbox()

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

function open(item: InboxItem, close: () => void) {
  close()
  void navigateTo({ path: "/inbox", query: inboxQuery(item) })
}
</script>

<template>
  <InboxDone v-if="current" :item="current" :finish="setDone" />
  <UPopover
    v-if="shown"
    :reference="reference"
    @update:open="(open) => open && refresh()"
    :content="{ side: reference ? 'top' : 'bottom', sideOffset: 10 }"
    :ui="{ content: 'w-80 max-w-[calc(100vw-1rem)] rounded-[12px] p-1.5' }"
  >
    <template #default="{ open: opened }">
      <UTooltip text="Inbox" :disabled="opened" :content="{ side: 'top', sideOffset: 8 }">
        <UButton
          :aria-label="anyUnread ? 'Inbox, unread notification' : 'Inbox'"
          class="relative size-7 shrink-0 justify-center"
          color="neutral"
          icon="i-mingcute-inbox-line"
          size="xs"
          variant="ghost"
        >
          <template v-if="anyUnread" #trailing>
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
      </div>
      <InboxRelease @open="close" />
      <ul v-if="recent.length" class="flex flex-col">
        <li v-for="group in recent" :key="group.key">
          <InboxRow
            :finish="group.items.length === 1 || group.head.conversationId ? setDone : undefined"
            :finish-item="group.items.find((item) => !item.recipientName)"
            :item="group.head"
            :unread="group.unread > 0"
            @open="open(group.head, close)"
          />
        </li>
      </ul>
      <NuxtLink
        class="mt-1 flex h-8 items-center justify-between rounded-lg px-2.5 text-sm text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
        to="/inbox"
        @click="close"
      >
        Open Inbox
        <UIcon class="size-4" name="i-mingcute-arrow-right-line" />
      </NuxtLink>
    </template>
  </UPopover>
</template>
