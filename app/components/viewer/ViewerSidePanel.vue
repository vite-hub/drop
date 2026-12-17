<script setup lang="ts" generic="T extends string">
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/vue/tabs"

const props = defineProps<{
  tab: T | null
  items: readonly { value: T; label: string; icon: string; badge?: number }[]
}>()
const emit = defineEmits<{ close: []; "update:tab": [tab: T] }>()
const panel = useTemplateRef<HTMLElement>("panel")
watch(
  () => props.tab && panel.value,
  (element) => {
    element?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  },
  { flush: "post" },
)
</script>

<template>
  <aside
    id="drop-review"
    ref="panel"
    aria-label="Review"
    :inert="!tab"
    class="shrink-0 overflow-hidden bg-default motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out max-sm:fixed max-sm:inset-y-0 max-sm:right-0 max-sm:z-50"
    :class="tab ? 'w-96 max-sm:w-full' : 'w-0'"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <Tabs
      :value="tab ?? items[0]?.value"
      class="flex h-full w-96 flex-col border-l border-default max-sm:w-screen"
      @update:value="emit('update:tab', $event as T)"
    >
      <div class="flex h-11 shrink-0 items-center justify-between border-b border-default px-2">
        <TabsList aria-label="Review tools" class="flex h-full min-w-0 gap-1 overflow-x-auto">
          <TabsTab
            v-for="item in items"
            :key="item.value"
            :value="item.value"
            class="inline-flex items-center gap-1.5 border-b-2 border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted hover:text-default max-sm:text-xs aria-selected:border-inverted aria-selected:text-highlighted"
          >
            <Icon :name="item.icon" class="size-4 max-sm:hidden" />
            {{ item.label }}
            <span v-if="item.badge" class="text-xs tabular-nums">{{ item.badge }}</span>
          </TabsTab>
        </TabsList>
        <UiButton
          aria-label="Close review panel"
          icon="i-mingcute-close-line"
          size="sm"
          variant="ghost"
          @click="emit('close')"
        />
      </div>
      <TabsPanel
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        keep-mounted
        class="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <slot :name="item.value" />
      </TabsPanel>
    </Tabs>
  </aside>
</template>
