<script setup lang="ts">
import UiBadge from "../../../app/components/ui/Badge.vue"
import UiRadioGroup from "../../../app/components/ui/RadioGroup.vue"

import type { Hand } from "../lib/messages"

defineProps<{ current?: Hand; denied?: boolean }>()
const choice = defineModel<Hand>("choice", { default: "press" })
</script>

<template>
  <div class="flex flex-col gap-4">
    <UiRadioGroup
      v-model="choice"
      legend="Where should the hand show?"
      :ui="{
        legend: 'sr-only',
        fieldset: 'gap-0 -mx-3',
        item: 'rounded-md px-3 py-2.5 transition-colors hover:bg-muted active:bg-elevated',
      }"
      :items="[
        {
          value: 'press',
          label: 'When I click Drop',
          description: 'The hand stays hidden except on sites you’ve saved.',
        },
        {
          value: 'everywhere',
          label: 'On every page',
        },
      ]"
    >
      <template #label="{ item }">
        <span class="flex items-center gap-2">
          {{ item.label }}
          <UiBadge v-if="item.value === 'press'" color="neutral" variant="soft" label="Default" />
        </span>
      </template>
    </UiRadioGroup>

    <p v-if="denied" class="flex gap-2 text-sm text-error" role="alert" data-testid="hand-denied">
      <Icon name="i-mingcute-warning-line" class="mt-0.5 size-4 shrink-0" />
      <span>Access denied. Select “On every page” again and choose Allow to retry.</span>
    </p>
    <div
      v-else-if="choice === 'everywhere' && current !== 'everywhere'"
      class="rounded-lg bg-elevated p-3 text-sm text-muted"
      data-testid="hand-warning"
    >
      When you save, your browser asks to let Drop “read and change all your data on all websites”.
    </div>
  </div>
</template>
