<script setup lang="ts">
import {
  Bubble,
  BubbleContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerViewport,
} from "vite-hub/ui"
import "vite-hub/ui/styles/chat.css"
import type { DropComment } from "#shared/types"

const props = defineProps<{
  comments: DropComment[]
  decisions: Parameters<typeof chatItems>[0]["decisions"]
  askedAt: number
  owner: boolean
  variants?: { id: string; label: string }[]
}>()
const emit = defineEmits<{
  openComment: [comment: DropComment]
  draftChange: [id: string, pending: boolean]
}>()

const items = computed(() =>
  chatItems({
    comments: props.comments,
    decisions: props.decisions,
    askedAt: props.askedAt,
    owner: props.owner,
    variants: props.variants,
  }),
)
const day = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
function dayLabel(at: number) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  return days > -2 ? relative.format(days, "day").replace(/^./, (c) => c.toUpperCase()) : day.format(at)
}
const firstQuestion = computed(() => items.value.find((item) => item.kind === "question" && !item.replaced)?.id)
type Item = (typeof items.value)[number]
const same = (before: Item | undefined, item: Item | undefined) =>
  before?.kind === "message" &&
  item?.kind === "message" &&
  before.mine === item.mine &&
  before.from === item.from &&
  new Date(before.at).toDateString() === new Date(item.at).toDateString()
const rows = computed(() => {
  return items.value
    .map((item, index) => {
      const before = items.value[index - 1]
      const newDay = !before || new Date(before.at).toDateString() !== new Date(item.at).toDateString()
      const turn = before?.kind !== "message" || item.kind !== "message" || before.mine !== item.mine
      return {
        item,
        day: newDay ? dayLabel(item.at) : undefined,
        sender:
          item.kind === "message" && !item.mine && (newDay || turn || before?.from !== item.from)
            ? item.from
            : undefined,
        gap: Boolean(before) && turn,
        joined: { before: same(before, item), after: same(item, items.value[index + 1]) },
      }
    })
    .filter(({ item }) => item.kind === "message" || item.replaced || item.id === firstQuestion.value)
})
const ids = computed(() => rows.value.map(({ item }) => item.id))
const isImage = (type: string) => type.startsWith("image/")

const composer = useTemplateRef<{ focus: () => void }>("composer")
defineExpose({ focus: () => composer.value?.focus() })
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <MessageScroller class="min-h-0 flex-1">
      <MessageScrollerViewport>
        <MessageScrollerContent aria-label="Chat" class="gap-0.5! px-3 py-3.5" :items="ids" role="log">
          <p v-if="!items.length" class="m-auto max-w-xs p-6 text-center text-sm text-balance text-muted">
            No messages yet. What you write here is a comment on the whole drop.
          </p>
          <MessageScrollerItem v-for="{ item, day, sender, gap, joined } in rows" :key="item.id" :message-id="item.id">
            <p v-if="day" class="mt-2 mb-1 text-center text-xs text-muted">{{ day }}</p>
            <p v-if="sender" class="mt-2 px-3 text-xs text-muted">{{ sender }}</p>
            <Bubble
              v-if="item.kind === 'message'"
              :align="item.mine ? 'end' : 'start'"
              :class="[item.pending && 'opacity-60', gap && !sender && 'mt-2']"
              :variant="item.mine ? 'solid' : 'soft'"
            >
              <BubbleContent
                class="max-w-full! px-[11px]! py-[7px]! whitespace-pre-wrap"
                :class="[
                  item.mine
                    ? [joined.before && 'rounded-tr-[4px]!', joined.after && 'rounded-br-[4px]!']
                    : [joined.before && 'rounded-tl-[4px]!', joined.after && 'rounded-bl-[4px]!'],
                ]"
              >
                <button
                  v-if="item.ref"
                  class="mb-0.5 block text-xs opacity-70 hover:underline focus-visible:underline focus-visible:outline-none"
                  type="button"
                  @click="emit('openComment', item.ref.comment)"
                >
                  {{ item.ref.label }}
                </button>
                <template v-if="item.body">{{ item.body }}</template>
                <span v-for="file in item.attachments" :key="file.id" class="mt-1 block">
                  <img
                    v-if="isImage(file.contentType)"
                    :alt="file.filename"
                    class="max-h-40 rounded-lg"
                    loading="lazy"
                    :src="file.url"
                  />
                  <a v-else class="underline" :href="file.url" rel="noopener" target="_blank">{{ file.filename }}</a>
                </span>
              </BubbleContent>
            </Bubble>
            <section
              v-else-if="item.replaced"
              :aria-label="item.question"
              class="my-1.5 grid w-[92%] gap-1.5 rounded-[14px] border border-default bg-default p-2.5 opacity-55"
            >
              <h4 class="text-[13px] font-semibold text-highlighted">{{ item.question }}</h4>
              <span
                v-for="(option, n) in item.options"
                :key="n"
                class="flex items-start gap-2 rounded-[9px] border border-inverted bg-default px-2.5 py-1.5 text-sm"
              >
                <b class="mt-px grid size-5 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-medium">{{
                  n + 1
                }}</b>
                <span class="min-w-0 [overflow-wrap:anywhere]">{{ option }}</span>
              </span>
              <span class="text-xs text-warning">Replaced by a newer question</span>
            </section>
            <div v-else-if="item.id === firstQuestion" class="chat-question my-1.5 w-full">
              <slot name="decision" />
            </div>
          </MessageScrollerItem>
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton aria-label="Scroll to the newest message">
        <Icon name="i-mingcute-down-line" />
      </MessageScrollerButton>
    </MessageScroller>
    <slot name="agent-mentions" :activity="ids" />
    <div class="mx-2.5 mb-2.5 shrink-0 rounded-3xl border border-default focus-within:border-accented">
      <ViewerPageComposer
        ref="composer"
        label="Message"
        placeholder="Write a message…"
        @draft-change="(id, pending) => emit('draftChange', id, pending)"
      />
    </div>
  </div>
</template>

<style scoped>
.chat-question :deep(.decision:not([data-full]) .frame) {
  border-radius: 5px 17px 17px;
  box-shadow: none;
  border-color: transparent;
  background: var(--ui-bg-muted);
}
.chat-question :deep(.decision:not([data-full]) .head h2) {
  font-size: 0.9375rem;
  line-height: 1.4;
  text-wrap: pretty;
}
.chat-question :deep(.opts:not(.cards) .opt) {
  position: relative;
  min-height: 44px;
  padding-bottom: 14px;
}
.chat-question :deep(.opts:not(.cards) .opt:not(:hover)) {
  background: transparent;
}
.chat-question :deep(.opts:not(.cards) .mark) {
  border: 1px solid var(--ui-text-dimmed);
}
.chat-question :deep(.opts:not(.cards) .opt::after) {
  content: "";
  position: absolute;
  inset: auto 8px 5px 31px;
  height: 4px;
  border-radius: 4px;
  background: var(--ui-bg-accented);
}
.chat-question :deep(.opts:not(.cards) .opt[data-results]::before) {
  inset: auto auto 5px 31px;
  width: calc(100% - 39px);
  height: 4px;
  z-index: 1;
  border-radius: 4px;
  background: var(--ui-text-muted);
  transform-origin: left;
  scale: var(--share) 1;
  transition: scale 240ms var(--ease);
}
.chat-question :deep(.opts:not(.cards) .opt[aria-pressed="true"]::before) {
  background: var(--ui-text-highlighted);
}
</style>
