<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { thisComputerConnectUrl } from "#shared/everyplace"

const { machines, status, refresh, change, disconnect } = useAgentMachines()
const { everyplaceOrigin } = useRuntimeConfig().public
const dropOrigin = useRequestURL().origin
const connect = `${everyplaceOrigin}/link/drop?origin=${encodeURIComponent(dropOrigin)}`
const thisComputer = thisComputerConnectUrl(dropOrigin)
const choosing = ref(false)

useEventListener("focus", () => refresh())
</script>

<template>
  <section class="mt-8" aria-labelledby="agents-computers">
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 id="agents-computers" class="label-mono">Your computers</h2>
      <UiButton
        v-if="machines.length"
        label="Connect with Everyplace"
        size="xs"
        variant="outline"
        @click="choosing = true"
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
        <UiButton label="Connect with Everyplace" @click="choosing = true" />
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
    <UiModal
      v-model:open="choosing"
      title="Connect with Everyplace"
      description="Which computer runs your agent sessions?"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <div class="flex flex-col gap-1">
            <UiButton
              :href="thisComputer"
              target="_blank"
              rel="noopener"
              icon="i-mingcute-computer-line"
              label="This computer"
              variant="outline"
              block
              @click="choosing = false"
            />
            <p class="text-xs text-muted">
              If the page doesn't load, Everyplace isn't running here or is out of date. Install or update it from
              everyplace.dev, start it, and try again.
            </p>
          </div>
          <div class="flex flex-col gap-1">
            <UiButton
              :href="connect"
              target="_blank"
              rel="noopener"
              icon="i-mingcute-external-link-line"
              label="Another computer"
              variant="outline"
              block
              @click="choosing = false"
            />
            <p class="text-xs text-muted">Opens Everyplace in a browser paired with that computer.</p>
          </div>
        </div>
      </template>
    </UiModal>
  </section>
</template>
