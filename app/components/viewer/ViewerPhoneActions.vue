<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"

const { items } = defineProps<{
  items: DropdownMenuItem[][]
  done?: { label: string; icon: string; restore: boolean; run: (until?: number) => unknown }
}>()
const emit = defineEmits<{ pick: [run: () => unknown] }>()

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
const row =
  "flex min-h-11 lg:pointer-fine:min-h-8 w-full items-center gap-3 px-4 text-left text-sm text-default outline-none focus-visible:bg-elevated active:bg-elevated disabled:opacity-50"
</script>

<template>
  <div
    class="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"
    data-phone-actions
  >
    <div v-if="done" class="grid auto-cols-fr grid-flow-col gap-2 px-4 pt-3 pb-2">
      <UiButton
        class="min-h-11 w-full justify-center"
        :icon="done.icon"
        :label="done.label"
        @click="emit('pick', () => done?.run())"
      />
      <InboxSnooze v-if="!done.restore" @snooze="(until) => emit('pick', () => done?.run(until))">
        <UiButton class="min-h-11 w-full justify-center" icon="i-mingcute-time-line" label="Snooze" variant="outline" />
      </InboxSnooze>
    </div>
    <div v-for="(group, at) in groups" :key="at" class="border-default py-1" :class="(at > 0 || done) && 'border-t'">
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
          @click="item.to || emit('pick', () => item.onSelect?.($event))"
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
