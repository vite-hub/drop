<script setup lang="ts">
import type { DocHeaderFact } from "#shared/doc-header"
import type { DocWidth } from "#shared/doc-width"
import { type Lifetime, lifetimeHint } from "#shared/expiry"
import type { DropDetail } from "#shared/types"
import type { DropdownMenuItem } from "~/utils/controls"

const { drop, lifetime } = defineProps<{
  drop: DropDetail
  facts: DocHeaderFact[]
  related: { id: string; title: string }[]
  icons: { label: string; icon: string; pressed?: boolean; to?: string; run?: () => unknown }[]
  widths?: { value: DocWidth; label: string }[]
  lifetime?: ReturnType<typeof useLifetime>
  items: DropdownMenuItem[][]
  tools: DropdownMenuItem[]
  done?: { label: string; icon: string; restore: boolean; run: (until?: number) => unknown }
  trash?: () => unknown
}>()
const emit = defineEmits<{ pick: [run: () => unknown] }>()
const access = useShareAccess(() => drop)
const width = defineModel<DocWidth>("width", { required: true })

const stays = computed(() => {
  if (!lifetime) return ""
  const folder = lifetime.folder.value
  const hint = lifetimeHint(lifetime.fixed.value ? "keep" : lifetime.current.value, lifetime.days.value)
  return folder && !lifetime.fixed.value ? `${hint} Set on its folder, ${folder.title}.` : hint
})
const setLifetime = (value?: Lifetime) =>
  lifetime?.choices.value.find((choice) => choice.value === value && !choice.disabled)?.select()
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"
    data-drop-details
  >
    <ViewerPhoneActions v-if="done" class="contents" :done="done" :items="[]" @pick="emit('pick', $event)" />
    <div aria-label="Actions" class="flex gap-0.5 px-2.5 pt-3" role="group">
      <UiTooltip v-for="tool in icons" :key="tool.label" :text="tool.label">
        <UiButton
          :aria-label="tool.label"
          :aria-pressed="tool.pressed"
          class="pointer-coarse:size-11"
          :icon="tool.icon"
          size="sm"
          :to="tool.to"
          variant="ghost"
          @click="tool.run && emit('pick', tool.run)"
        />
      </UiTooltip>
    </div>
    <div class="space-y-4 p-4">
      <section aria-label="Share">
        <ShareAccess :access="access" :drop="drop" label="Share" />
      </section>
      <section v-if="widths" class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-medium text-highlighted">Width</h3>
        <UiSegmented v-model="width" aria-label="Width" compact :items="widths" />
      </section>
      <section v-if="lifetime">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-medium text-highlighted">Lifetime</h3>
          <UiSegmented
            v-if="lifetime.choosable.value"
            aria-label="Lifetime"
            compact
            :items="lifetime.choices.value"
            manual
            :model-value="lifetime.current.value"
            @update:model-value="setLifetime"
          />
        </div>
        <p
          class="mt-1.5 text-xs text-pretty text-muted"
          :class="lifetime.choosable.value && !lifetime.folder.value && 'pointer-fine:sr-only'"
          role="status"
        >
          {{ stays }}
        </p>
        <UiButton
          v-if="lifetime.choosable.value && lifetime.reset.value"
          class="mt-2"
          :disabled="lifetime.reset.value.disabled"
          icon="i-mingcute-refresh-2-line"
          :label="lifetime.reset.value.label"
          size="sm"
          variant="outline"
          @click="lifetime.reset.value?.select()"
        />
      </section>
      <section class="pt-2">
        <h3 class="mb-2.5 label-mono">About</h3>
        <ViewerMetadata :drop="drop" :facts="facts" :related="related" />
      </section>
    </div>
    <details v-if="tools.length" class="shrink-0">
      <summary class="cursor-pointer px-4 py-2 text-sm font-medium">Page tools</summary>
      <ViewerPhoneActions :items="[tools]" @pick="emit('pick', $event)" />
    </details>
    <ViewerPhoneActions v-if="items.length" class="contents" :items="items" @pick="emit('pick', $event)" />
    <div v-if="trash" class="mt-auto p-4">
      <UiButton
        block
        class="bg-error/10 pointer-coarse:h-11"
        color="error"
        icon="i-mingcute-delete-2-line"
        label="Move to Trash"
        variant="ghost"
        @click="emit('pick', trash)"
      />
    </div>
  </div>
</template>
