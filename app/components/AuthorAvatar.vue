<script setup lang="ts">
const { author, large = false } = defineProps<{
  large?: boolean
  author: { name: string; image?: string | null; agent?: string | null; model?: string | null; via?: string | null }
}>()
</script>

<template>
  <UiTooltip :content="{ side: 'top', align: 'start' }" :disabled="!author.agent" :text="writerDetail(author)">
    <span class="relative inline-flex shrink-0 self-center">
      <span
        v-if="author.agent"
        class="grid place-items-center rounded-full bg-elevated"
        :class="large ? 'size-9' : 'size-5'"
        data-agent
      >
        <AgentIcon :class="large ? 'size-5' : 'size-3.5'" kind="agent" :name="author.agent" />
      </span>
      <UiAvatar
        :alt="author.name"
        :class="
          author.agent
            ? `absolute -right-1 -bottom-0.5 ring-[1.5px] ring-(--ui-bg) ${large ? '' : 'size-3.5'}`
            : undefined
        "
        :size="author.agent ? '3xs' : large ? 'lg' : '2xs'"
        :src="author.image ?? undefined"
      />
    </span>
  </UiTooltip>
</template>
