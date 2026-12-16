<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"

const { items } = defineProps<{
  items: DropdownMenuItem[][]
  done?: { label: string; icon: string; restore: boolean; run: (until?: number) => unknown }
  questions: number
  comments: number
}>()
const emit = defineEmits<{ questions: []; comments: [] }>()
const open = defineModel<boolean>("open", { required: true })

const NuxtLink = resolveComponent("NuxtLink")
const groups = computed(() =>
  items.map((group) =>
    group.flatMap((item) =>
      item.children
        ? [{ ...item, type: "label" as const }, ...item.children.flat()]
        : item.type === "separator"
          ? []
          : [item],
    ),
  ),
)
let picked: (() => unknown) | undefined
function pick(run: () => unknown) {
  picked = run
  open.value = false
}
function runAfterFocusReturns() {
  const run = picked
  picked = undefined
  if (run) void nextTick(run)
}
const row =
  "flex min-h-11 w-full items-center gap-3 px-4 text-left text-sm text-default outline-none focus-visible:bg-elevated active:bg-elevated disabled:opacity-50"
</script>

<template>
  <UiModal
    v-model:open="open"
    title="More"
    :content="{ onCloseAutoFocus: runAfterFocusReturns }"
    :ui="{
      overlay: 'z-[65] bg-black/30',
      content:
        'z-[65] top-auto bottom-0 left-0 max-h-[85dvh] w-full max-w-none translate-x-0 translate-y-0 divide-y-0 overflow-y-auto overscroll-contain rounded-none rounded-t-2xl pb-[env(safe-area-inset-bottom)]',
    }"
  >
    <template #content>
      <div data-phone-sheet>
        <div v-if="done" class="grid auto-cols-fr grid-flow-col gap-2 px-4 pt-4 pb-2">
          <UiButton
            class="min-h-11 w-full justify-center"
            :icon="done.icon"
            :label="done.label"
            @click="pick(() => done?.run())"
          />
          <InboxSnooze v-if="!done.restore" @snooze="(until) => pick(() => done?.run(until))">
            <UiButton
              class="min-h-11 w-full justify-center"
              icon="i-mingcute-time-line"
              label="Snooze"
              variant="outline"
            />
          </InboxSnooze>
        </div>
        <div class="py-1">
          <button v-if="questions" :class="row" type="button" @click="pick(() => emit('questions'))">
            <Icon class="size-4.5 shrink-0 text-muted" name="i-mingcute-question-line" />
            <span class="flex-1 truncate"
              >{{ questions }} {{ questions === 1 ? "question" : "questions" }} to answer</span
            >
          </button>
          <button :class="row" type="button" @click="pick(() => emit('comments'))">
            <Icon class="size-4.5 shrink-0 text-muted" :name="COMMENT_ICON" />
            <span class="flex-1 truncate">Comments</span>
            <span v-if="comments" class="text-xs text-muted tabular-nums">{{ comments }}</span>
          </button>
        </div>
        <div v-for="(group, at) in groups" :key="at" class="border-t border-default py-1">
          <template v-for="item in group" :key="item.label">
            <p v-if="item.type === 'label'" class="px-4 pt-2 pb-1 text-xs text-muted">{{ item.label }}</p>
            <component
              :is="item.to ? NuxtLink : 'button'"
              v-else
              :aria-pressed="item.type === 'checkbox' ? Boolean(item.checked) : undefined"
              :class="[row, item.color === 'error' && 'text-error']"
              :data-usage="item.usageControl"
              :disabled="item.disabled"
              :to="item.to"
              :type="item.to ? undefined : 'button'"
              @click="item.to ? (open = false) : pick(() => item.onSelect?.($event))"
            >
              <Icon
                v-if="item.icon"
                class="size-4.5 shrink-0"
                :class="item.color !== 'error' && 'text-muted'"
                :name="item.icon"
              />
              <span class="flex-1 truncate">{{ item.label }}</span>
              <span v-if="item.value" class="text-xs text-muted">{{ item.value }}</span>
              <Icon v-if="item.checked" class="size-4 shrink-0" name="i-mingcute-check-line" />
            </component>
          </template>
        </div>
      </div>
    </template>
  </UiModal>
</template>
