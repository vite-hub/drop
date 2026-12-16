<script setup lang="ts">
const { author, large = false } = defineProps<{
  large?: boolean
  author: { name: string; image?: string | null; agent?: string | null; model?: string | null; via?: string | null }
}>()
</script>

<template>
  <UiTooltip :content="{ side: 'top', align: 'start' }" :disabled="!author.agent" :text="writerDetail(author)">
    <span class="relative inline-flex shrink-0 self-center">
      <UiAvatar
        :alt="author.name"
        :class="large ? 'size-9 text-sm' : 'size-5 text-[9px]'"
        :src="author.image ?? undefined"
      />
      <span
        v-if="author.agent"
        class="absolute -right-1 -bottom-0.5 grid place-items-center rounded-full bg-default ring-[1.5px] ring-(--ui-bg)"
        :class="large ? 'size-4' : 'size-3'"
        data-agent
      >
        <AgentIcon :class="large ? 'size-2.5' : 'size-2'" kind="agent" :name="author.agent" />
      </span>
    </span>
  </UiTooltip>
</template>
