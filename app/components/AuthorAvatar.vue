<script setup lang="ts">
const { author } = defineProps<{
  author: { name: string; image?: string | null; agent?: string | null; model?: string | null; via?: string | null }
}>()
</script>

<template>
  <UiTooltip :content="{ side: 'top', align: 'start' }" :disabled="!author.agent" :text="writerDetail(author)">
    <span class="relative inline-flex shrink-0 self-center">
      <UiAvatar :alt="author.name" class="size-5 text-[9px]" :src="author.image ?? undefined" />
      <span
        v-if="author.agent"
        class="absolute -right-1 -bottom-0.5 grid size-3 place-items-center rounded-full bg-default ring-[1.5px] ring-(--ui-bg)"
        data-agent
      >
        <AgentIcon class="size-2" kind="agent" :name="author.agent" />
      </span>
    </span>
  </UiTooltip>
</template>
