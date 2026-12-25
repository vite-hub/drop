<script setup lang="ts">
import { Avatar } from "unlogo/vue"
import type { InboxItem } from "#shared/inbox"

const { item, userId } = defineProps<{ item: InboxItem; userId?: string }>()
const source = computed(() => inboxSource(item, userId))
const name = computed(() => item.recipientName || item.author.name)
const photo = computed(() => (item.recipientName ? null : item.author.image) ?? undefined)
</script>

<template>
  <!-- Keep these Simple Icons paths in the Inbox chunk, outside Nuxt Icon’s global client bundle. -->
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
        <svg class="size-2.5 text-highlighted" viewBox="0 0 24 24">
          <path
            fill="currentColor"
            d="M14.234 10.162L22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299l-.929-1.329L3.076 1.56h3.182l5.965 8.532l.929 1.329l7.754 11.09h-3.182z"
          />
        </svg>
      </span>
    </template>
    <ViteHubMark v-else-if="source.project === 'ViteHub'" class="size-4.5 text-highlighted" />
    <DropMark v-else-if="source.project === 'Drop'" class="w-5" />
    <svg v-else-if="source.project === 'Discord'" class="size-5 text-[#5865f2]" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M20.317 4.37a19.8 19.8 0 0 0-4.885-1.515a.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.3 18.3 0 0 0-5.487 0a13 13 0 0 0-.617-1.25a.08.08 0 0 0-.079-.037A19.7 19.7 0 0 0 3.677 4.37a.1.1 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.08.08 0 0 0 .031.057a19.9 19.9 0 0 0 5.993 3.03a.08.08 0 0 0 .084-.028a14 14 0 0 0 1.226-1.994a.076.076 0 0 0-.041-.106a13 13 0 0 1-1.872-.892a.077.077 0 0 1-.008-.128a10 10 0 0 0 .372-.292a.07.07 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.07.07 0 0 1 .078.01q.181.149.373.292a.077.077 0 0 1-.006.127a12.3 12.3 0 0 1-1.873.892a.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.08.08 0 0 0 .084.028a19.8 19.8 0 0 0 6.002-3.03a.08.08 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.06.06 0 0 0-.031-.03M8.02 15.33c-1.182 0-2.157-1.085-2.157-2.419c0-1.333.956-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.956 2.418-2.157 2.418m7.975 0c-1.183 0-2.157-1.085-2.157-2.419c0-1.333.955-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.946 2.418-2.157 2.418"
      />
    </svg>
    <svg v-else-if="source.project === 'Nuxt'" class="size-5 text-emerald-500" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M13.464 19.83h8.922c.283 0 .562-.073.807-.21a1.6 1.6 0 0 0 .591-.574a1.53 1.53 0 0 0 .216-.783a1.53 1.53 0 0 0-.217-.782L17.792 7.414a1.6 1.6 0 0 0-.591-.573a1.65 1.65 0 0 0-.807-.21c-.283 0-.562.073-.807.21a1.6 1.6 0 0 0-.59.573L13.463 9.99L10.47 4.953a1.6 1.6 0 0 0-.591-.573a1.65 1.65 0 0 0-.807-.21c-.284 0-.562.073-.807.21a1.6 1.6 0 0 0-.591.573L.216 17.481a1.53 1.53 0 0 0-.217.782c0 .275.074.545.216.783a1.6 1.6 0 0 0 .59.574c.246.137.525.21.808.21h5.6c2.22 0 3.856-.946 4.982-2.79l2.733-4.593l1.464-2.457l4.395 7.382h-5.859Zm-6.341-2.46l-3.908-.002l5.858-9.842l2.923 4.921l-1.957 3.29c-.748 1.196-1.597 1.632-2.916 1.632"
      />
    </svg>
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
