<script setup lang="ts">
import { Avatar } from "unlogo/vue"
import type { InboxItem } from "#shared/inbox"

const { item, userId } = defineProps<{ item: InboxItem; userId?: string }>()
const source = computed(() => inboxSource(item, userId))
const name = computed(() => item.recipientName || item.author.name)
const photo = computed(() => (item.recipientName ? null : item.author.image) ?? undefined)
</script>

<template>
  <span
    aria-hidden="true"
    class="relative grid size-8.5 shrink-0 place-items-center rounded-full text-sm font-medium text-toned"
    :class="{
      'bg-elevated': !source.project || source.project === 'ViteHub',
      'bg-indigo-500/10': source.project === 'Discord',
      'bg-emerald-500/10': source.project === 'Nuxt',
      'bg-amber-500/10': source.project === 'Drop',
    }"
    :title="item.recipientName ? `To ${name}` : writerDetail(item.author)"
  >
    <template v-if="source.handle">
      <Avatar :name="source.handle" :user="`twitter:${source.handle}`" :size="34" />
      <span class="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-default">
        <Icon class="size-2.5 text-highlighted" name="i-simple-icons-x" />
      </span>
    </template>
    <ViteHubMark v-else-if="source.project === 'ViteHub'" class="size-4.5 text-highlighted" />
    <DropMark v-else-if="source.project === 'Drop'" class="w-5" />
    <Icon v-else-if="source.project === 'Discord'" name="i-simple-icons-discord" class="size-5 text-[#5865f2]" />
    <Icon v-else-if="source.project === 'Nuxt'" name="i-simple-icons-nuxt" class="size-5 text-emerald-500" />
    <AgentIcon v-else-if="source.project === 'T3'" name="T3 Code" class="size-full" />
    <AgentIcon
      v-else-if="item.author.agent && !item.recipientName"
      :name="item.author.agent"
      kind="agent"
      class="size-5"
    />
    <Avatar v-else :name="name" :src="photo" :size="34" />
  </span>
</template>
