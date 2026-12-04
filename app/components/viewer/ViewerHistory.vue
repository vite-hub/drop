<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { agentLabel } from "#shared/agent"
import { declaredAgent } from "#shared/agents"
import { dropPath } from "#shared/links"
import type { DropComment, DropDetail, DropVersion } from "#shared/types"

const props = defineProps<{ drop: DropDetail; comments: DropComment[]; selected?: number }>()
const emit = defineEmits<{ open: [version: DropVersion] }>()
const origin = useRequestURL().origin
const versionLink = (version: DropVersion) => `${origin}${dropPath(props.drop, version.version)}`

const writer = (version: DropVersion) =>
  version.agent ? declaredAgent(version.actorName, version.agent.harness) : { label: version.actorName, via: null }

function talk(version: DropVersion) {
  if (version.version > props.drop.version) return ""
  const written = props.comments.filter((comment) => comment.version === version.version).length
  return written ? `${written} ${written === 1 ? "comment" : "comments"}` : ""
}
</script>

<template>
  <ol class="p-2">
    <li v-for="(version, index) in drop.versions" :key="version.version" class="group/row relative">
      <span
        v-if="index < drop.versions.length - 1"
        class="absolute top-6 bottom-0 left-[19.5px] w-px translate-y-1.5 bg-(--ui-border)"
        aria-hidden="true"
      />
      <button
        :aria-label="`What changed in v${version.version}`"
        :aria-describedby="agentLabel(version.agent) ? `version-agent-${version.version}` : undefined"
        :aria-pressed="selected === version.version"
        class="group relative flex w-full cursor-pointer gap-3 rounded-md py-2.5 pr-11 pl-3 text-left text-sm outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-pressed:bg-elevated"
        type="button"
        @click="emit('open', version)"
      >
        <span
          class="mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-(--ui-bg) group-hover:ring-(--ui-bg-elevated) group-aria-pressed:ring-(--ui-bg-elevated)"
          :class="version.current ? 'bg-inverted' : 'bg-accented'"
        />
        <span class="min-w-0 flex-1 space-y-0.5">
          <span class="flex items-center gap-2">
            <span class="font-mono text-xs text-muted">v{{ version.version }}</span>
            <UBadge v-if="version.current" color="neutral" label="Viewing" size="sm" variant="soft" />
          </span>
          <span v-if="version.note || index === drop.versions.length - 1" class="block text-highlighted">{{
            version.note ?? "First version"
          }}</span>
          <span class="flex min-w-0 items-center gap-1 text-xs text-muted"
            ><AgentIcon
              v-if="version.agent?.harness?.trim()"
              class="size-3"
              kind="agent"
              :name="writer(version).label"
            /><span class="min-w-0"
              >{{ writer(version).label
              }}<span v-if="writer(version).via" class="text-dimmed"> via {{ writer(version).via }}</span> ·
              <RelativeTime format="short" :at="version.createdAt" /><template v-if="talk(version)">
                · {{ talk(version) }}</template
              ></span
            ></span
          >
          <span
            v-if="agentLabel(version.agent)"
            :id="`version-agent-${version.version}`"
            class="block text-xs leading-relaxed wrap-anywhere text-muted"
          >
            {{ agentLabel(version.agent) }}
          </span>
        </span>
        <UIcon class="mt-1 size-4 shrink-0 text-dimmed group-hover:text-highlighted" name="i-mingcute-right-line" />
      </button>
      <p v-if="version.agent?.session?.thread" class="-mt-2 pb-2 pl-[34px] text-xs text-muted">
        <AgentThreadLink :thread="version.agent.session.thread" />
      </p>
      <UTooltip :text="`Copy link to v${version.version}`">
        <DropCopyButton
          :aria-label="`Copy link to v${version.version}`"
          class="absolute top-1.5 right-1.5 motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:focus-visible:opacity-100"
          icon="i-mingcute-link-line"
          size="xs"
          :value="versionLink(version)"
        />
      </UTooltip>
    </li>
  </ol>
</template>
