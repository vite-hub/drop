<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"

const { machines, status, refresh, change, disconnect } = useAgentMachines()
const { everyplaceOrigin } = useRuntimeConfig().public
const connect = `${everyplaceOrigin}/link/drop?origin=${encodeURIComponent(useRequestURL().origin)}`

const visibility = useDocumentVisibility()
useEventListener("focus", () => refresh())
useIntervalFn(() => visibility.value === "visible" && refresh(), 5000)
</script>

<template>
  <section class="mt-8" aria-labelledby="agents-computers">
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 id="agents-computers" class="label-mono">Your computers</h2>
      <UiButton
        v-if="machines.length"
        :href="connect"
        target="_blank"
        rel="noopener"
        label="Connect with Everyplace"
        size="xs"
        variant="outline"
      />
    </div>
    <ul class="divide-y divide-default rounded-lg border border-default">
      <li v-if="status === 'pending' && !machines.length" class="px-4 py-3">
        <UiSkeleton class="h-9 w-full" />
      </li>
      <li v-else-if="!machines.length" class="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <p class="max-w-sm text-sm text-pretty text-muted">
          Messages and answers you leave in Drop reach the session that made them.
        </p>
        <UiButton :href="connect" target="_blank" rel="noopener" label="Connect with Everyplace" />
      </li>
      <li v-for="row in machines" :key="row.machine" class="space-y-3 px-4 py-3">
        <div class="flex items-center gap-3">
          <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-elevated ring-1 ring-default ring-inset">
            <Icon name="i-mingcute-computer-line" class="size-4" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-highlighted">{{ row.machine }}</p>
            <p class="truncate text-xs text-muted">
              <template v-if="!row.enabled">Off</template>
              <template v-else-if="row.online">Connected</template>
              <template v-else>Last seen <RelativeTime :at="row.lastSeenAt" /></template>
            </p>
          </div>
          <UiSwitch
            :model-value="row.enabled"
            :aria-label="`${row.enabled ? 'Turn off' : 'Turn on'} ${row.machine}`"
            @update:model-value="(enabled) => change(row, { enabled })"
          />
          <UiButton label="Disconnect" size="sm" variant="ghost" @click="disconnect(row)" />
        </div>
        <UiSwitch
          class="sm:pl-12"
          label="Can start new sessions"
          :description="row.starts === false ? 'Turned off on that computer' : undefined"
          :disabled="row.starts === false"
          :model-value="row.allowStart && row.starts !== false"
          @update:model-value="(allowStart) => change(row, { allowStart })"
        />
      </li>
    </ul>
  </section>
</template>
