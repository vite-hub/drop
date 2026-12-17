<script setup lang="ts">
import type { AppConnections } from "#shared/types"

const { drop } = injectDrop()!
const notify = useNotify()
const busy = ref(false)

const connections = computed(() => drop.data.value?.connections)
const unknown = computed(() => new Set(connections.value?.unknown))
const known = computed(() => connections.value?.names.filter((name) => !unknown.value.has(name)) ?? [])
const unusable = computed(() =>
  connections.value?.approved ? "Not part of this approval" : "Not a connection on this Drop",
)

async function change(approve: boolean) {
  const current = drop.data.value
  if (busy.value || !current?.connections) return
  busy.value = true
  try {
    const url = `/api/drops/${current.id}/connections`
    const next = approve
      ? await $fetch<AppConnections>(url, {
          method: "PUT",
          body: { version: current.version, names: known.value },
        })
      : await $fetch<AppConnections>(url, { method: "DELETE" })
    if (drop.data.value?.id === current.id) drop.data.value = { ...drop.data.value, connections: next }
  } catch (error) {
    notify.fail(approve ? "Couldn't approve the connections" : "Couldn't take the approval back", error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    v-if="connections && (!connections.approved || connections.canApprove || connections.public)"
    class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-default px-3 py-2 text-xs text-muted"
    data-connections
  >
    <Icon name="i-mingcute-link-line" class="size-4 shrink-0 text-dimmed" />
    <template v-if="connections.public">
      <span>Connections are off while this app has a public link.</span>
    </template>
    <template v-else-if="!connections.canApprove">
      <span>This app's connections wait for an admin to approve them.</span>
    </template>
    <template v-else>
      <span class="flex flex-wrap items-center gap-1.5">
        {{ connections.approved ? "Uses" : "Asks to use" }}
        <span
          v-for="name in connections.names"
          :key="name"
          class="rounded bg-elevated px-1.5 py-0.5 font-mono text-default"
          :class="unknown.has(name) && 'text-dimmed line-through'"
          :title="unknown.has(name) ? unusable : undefined"
          >{{ name }}</span
        >
        <span v-if="unknown.size"
          >({{ [...unknown].join(", ") }} {{ connections.approved ? "not approved" : "unknown" }})</span
        >
      </span>
      <span v-if="connections.approved && connections.approval" class="text-dimmed">
        Approved by {{ connections.approval.byName }}
      </span>
      <UiButton
        v-if="connections.approved"
        class="ms-auto"
        label="Take back"
        :loading="busy"
        size="xs"
        variant="ghost"
        color="neutral"
        @click="change(false)"
      />
      <UiButton
        v-else
        class="ms-auto"
        label="Approve"
        :disabled="!known.length"
        :loading="busy"
        size="xs"
        @click="change(true)"
      />
    </template>
  </div>
</template>
