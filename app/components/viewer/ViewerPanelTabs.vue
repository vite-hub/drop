<script setup lang="ts">
const tab = defineModel<"comments" | "agent">("tab", { required: true })
const { comments } = defineProps<{ comments?: number }>()
const emit = defineEmits<{ close: [] }>()
const agentOwner = useAgentOwner()
const items = computed(() => [
  { label: "Comments", value: "comments" as const, badge: comments || undefined },
  { label: "Agent", value: "agent" as const },
])
</script>

<template>
  <div v-if="agentOwner" class="flex h-11 shrink-0 items-center justify-between border-b border-default pr-1.5 pl-2">
    <UiTabs
      v-if="comments !== undefined"
      v-model="tab"
      :items="items"
      size="xs"
      :ui="{ list: 'pointer-coarse:p-0.5', trigger: 'pointer-coarse:h-9' }"
    />
    <span v-else class="pl-2 text-sm font-medium">Agent</span>
    <UiButton
      aria-label="Collapse panel"
      class="pointer-coarse:size-11 pointer-coarse:justify-center"
      icon="i-mingcute-down-line"
      size="sm"
      variant="ghost"
      @click="emit('close')"
    />
  </div>
</template>
