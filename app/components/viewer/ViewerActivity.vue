<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { agentLabel } from "#shared/agent"
import { declaredAgent } from "#shared/agents"
import { dropPath } from "#shared/links"
import type { DropComment, DropDetail, DropVersion } from "#shared/types"

const props = defineProps<{ drop: DropDetail; comments: DropComment[]; selected?: number; focus?: number }>()
const emit = defineEmits<{ open: [version: DropVersion]; threads: [ids: string[]] }>()
const origin = useRequestURL().origin
const versionLink = (version: DropVersion) => `${origin}${dropPath(props.drop, version.version)}`

const entries = computed(() => buildActivity(props.drop.versions, props.comments))
const oldest = computed(() => props.drop.versions.at(-1)?.version)

const list = useTemplateRef<HTMLElement>("list")
const showFocused = () =>
  nextTick(() => list.value?.querySelector(`[data-version="${props.focus}"]`)?.scrollIntoView({ block: "nearest" }))
onMounted(() => props.focus && showFocused())
watch(
  () => props.focus,
  (version) => version && showFocused(),
)

const writer = (version: DropVersion) =>
  version.agent ? declaredAgent(version.actorName, version.agent.harness) : { label: version.actorName, via: null }

const activityId = useId()
const attributionId = (version: DropVersion) => `${activityId}-attribution-${version.version}`
const agentId = (version: DropVersion) => `${activityId}-agent-${version.version}`
const descriptionIds = (version: DropVersion) =>
  [version.publisher && attributionId(version), agentLabel(version.agent) && agentId(version)]
    .filter(Boolean)
    .join(" ") || undefined
</script>

<template>
  <ol ref="list" class="p-2">
    <li
      v-for="(entry, index) in entries"
      :key="entry.key"
      class="group/row relative"
      :data-version="entry.type === 'version' ? entry.version.version : undefined"
    >
      <span
        v-if="index < entries.length - 1"
        class="absolute top-6 bottom-0 left-[19.5px] w-px translate-y-1.5 bg-(--ui-border)"
        aria-hidden="true"
      />
      <template v-if="entry.type === 'version'">
        <button
          :aria-label="`What changed in v${entry.version.version}`"
          :aria-describedby="descriptionIds(entry.version)"
          :aria-pressed="selected === entry.version.version"
          class="group relative flex w-full cursor-pointer gap-3 rounded-md py-2.5 pr-11 pl-3 text-left text-sm outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-pressed:bg-elevated"
          type="button"
          @click="emit('open', entry.version)"
        >
          <span
            class="mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-(--ui-bg) group-hover:ring-(--ui-bg-elevated) group-aria-pressed:ring-(--ui-bg-elevated)"
            :class="entry.version.current ? 'bg-inverted' : 'bg-accented'"
          />
          <span class="min-w-0 flex-1 space-y-0.5">
            <span class="flex items-center gap-2">
              <span class="font-mono text-xs text-muted">v{{ entry.version.version }}</span>
              <UBadge v-if="entry.version.current" color="neutral" label="Viewing" size="sm" variant="soft" />
            </span>
            <span v-if="entry.version.note || entry.version.version === oldest" class="block text-highlighted">{{
              entry.version.note ?? "First version"
            }}</span>
            <span class="flex min-w-0 items-center gap-1 text-xs text-muted"
              ><AgentIcon
                v-if="entry.version.agent?.harness?.trim()"
                class="size-3"
                kind="agent"
                :name="writer(entry.version).label" /><span class="min-w-0"
                ><span :id="entry.version.publisher ? attributionId(entry.version) : undefined"
                  >{{ entry.version.publisher ? `${entry.version.publisher} with ` : ""
                  }}{{ writer(entry.version).label
                  }}<span v-if="writer(entry.version).via" class="text-dimmed">
                    via {{ writer(entry.version).via }}</span
                  >
                </span>
                · <RelativeTime format="short" :at="entry.version.createdAt" /></span
            ></span>
            <span
              v-if="agentLabel(entry.version.agent)"
              :id="agentId(entry.version)"
              class="block text-xs leading-relaxed wrap-anywhere text-muted"
            >
              {{ agentLabel(entry.version.agent) }}
            </span>
          </span>
          <UIcon class="mt-1 size-4 shrink-0 text-dimmed group-hover:text-highlighted" name="i-mingcute-right-line" />
        </button>
        <p v-if="entry.version.agent?.session?.thread" class="-mt-2 pb-2 pl-[34px] text-xs text-muted">
          <AgentThreadLink :thread="entry.version.agent.session.thread" />
        </p>
        <UTooltip :text="`Copy link to v${entry.version.version}`">
          <DropCopyButton
            :aria-label="`Copy link to v${entry.version.version}`"
            class="absolute top-1.5 right-1.5 motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:focus-visible:opacity-100"
            icon="i-mingcute-link-line"
            size="xs"
            :value="versionLink(entry.version)"
          />
        </UTooltip>
      </template>
      <button
        v-else
        class="group relative flex w-full cursor-pointer gap-3 rounded-md py-2 pr-3 pl-3 text-left text-sm outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
        type="button"
        @click="emit('threads', entry.threads)"
      >
        <span
          class="mt-2 size-2.5 shrink-0 rounded-full bg-(--ui-bg) ring-4 ring-(--ui-bg) group-hover:ring-(--ui-bg-elevated)"
        >
          <span class="block size-full rounded-full border border-accented" />
        </span>
        <span class="min-w-0 flex-1 text-xs text-muted"
          ><span class="text-default">{{ describeBurst(entry) }}</span> · <RelativeTime format="short" :at="entry.at"
        /></span>
        <UIcon class="mt-0.5 size-4 shrink-0 text-dimmed group-hover:text-highlighted" name="i-mingcute-right-line" />
      </button>
    </li>
  </ol>
</template>
