<script setup lang="ts" generic="T extends string">
import { TabsRoot, TabsList, TabsTrigger } from "reka-ui"
import { twMerge } from "tailwind-merge"
const model = defineModel<T>()
defineProps<{
  items: readonly { label: string; value: T; icon?: string; badge?: string | number }[]
  size?: string
  ui?: Record<string, string>
}>()
</script>
<template>
  <TabsRoot :model-value="model" :class="ui?.root" @update:model-value="model = $event as T"
    ><TabsList :class="twMerge('flex items-center rounded-lg bg-elevated p-1', ui?.list)">
      <TabsTrigger
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        :class="
          twMerge(
            'flex items-center justify-center gap-1.5 rounded-md px-2 font-medium whitespace-nowrap text-toned transition-colors hover:text-highlighted focus-visible:outline-2',
            size === 'xs' ? 'h-6 text-xs' : 'h-8 px-2.5 text-sm',
            model === item.value && ['bg-default text-highlighted shadow-xs dark:bg-accented', ui?.indicator],
            ui?.trigger,
          )
        "
      >
        <Icon v-if="item.icon" :name="item.icon" :class="ui?.leadingIcon" />{{ item.label
        }}<span v-if="item.badge != null" class="text-xs tabular-nums">{{ item.badge }}</span>
      </TabsTrigger>
    </TabsList></TabsRoot
  >
</template>
