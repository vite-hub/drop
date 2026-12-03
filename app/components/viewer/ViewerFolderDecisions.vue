<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { dropPath } from "#shared/links"
import type { DropApproval, DropLabel, DropPick } from "#shared/types"

type FolderDecision = {
  drop: { id: string; title: string; link: string; slug: string; version: number; label?: DropLabel; linked?: true }
  picks: DropPick[]
  approval?: DropApproval
  at: number
}

const props = defineProps<{ folder: string; children: readonly unknown[]; publicView?: boolean }>()
const { data } = useApi<{ decided: FolderDecision[]; waiting: number }>(
  () => `/api/drops/${props.folder}/folder-decisions`,
  { key: () => `folder-decisions:${props.folder}`, server: false, watch: [() => props.children] },
)
const decided = computed(() => data.value?.decided ?? [])
const waiting = computed(() => data.value?.waiting ?? 0)
const labelled = computed(() => decided.value.some((row) => row.drop.label))
const to = ({ drop }: FolderDecision) =>
  `${props.publicView ? dropPath(drop) : `/drops/${drop.id}`}?${new URLSearchParams({ in: props.folder })}`
const answer = (pick: DropPick) =>
  [pick.choices.map((choice) => choice.title).join(", "), pick.text && `“${pick.text}”`].filter(Boolean).join(" ")
const who = (pick: DropPick) => (pick.mine ? " · you" : pick.by ? ` · ${pick.by}` : "")
const when = (pick: DropPick, version: number) =>
  pick.version < version ? ` · answered on v${pick.version}` : pick.beforeEdit ? " · before an edit" : ""
</script>

<template>
  <section v-if="decided.length" aria-label="Decided in this folder" class="mt-6" data-folder-decisions>
    <h2 class="mb-1.5 flex items-baseline gap-2 border-b border-default pb-1.5 text-xs text-dimmed">
      <span>Decided</span>
      <span class="tabular-nums">{{ decided.length }}</span>
      <span v-if="waiting" class="ml-auto">
        {{ waiting === 1 ? "1 still waits for an answer" : `${waiting} still wait for an answer` }}
      </span>
    </h2>
    <ul class="-mx-2 flex flex-col gap-px">
      <li v-for="row in decided" :key="row.drop.id">
        <NuxtLink
          class="flex items-start gap-3 rounded-md px-2 py-1.5 outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
          :to="to(row)"
        >
          <span v-if="labelled" class="w-24 shrink-0">
            <DropLabelChip v-if="row.drop.label" :label="row.drop.label" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm text-highlighted">{{ row.drop.title }}</span>
            <span
              v-for="pick in row.picks"
              :key="`${pick.id} ${pick.mine ? '' : pick.by} ${pick.at}`"
              class="block truncate text-xs"
              data-pick
            >
              <span class="text-muted">{{ pick.question }}</span>
              {{ answer(pick) }}<span class="text-muted">{{ who(pick) }}{{ when(pick, row.drop.version) }}</span>
            </span>
            <span v-if="row.approval" class="flex items-center gap-1 text-xs text-muted" data-approval>
              <UIcon class="size-3.5" name="i-mingcute-check-line" />
              Approved at v{{ row.approval.version }}
            </span>
          </span>
          <RelativeTime class="shrink-0 text-xs text-muted tabular-nums" format="short" :at="row.at" />
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
