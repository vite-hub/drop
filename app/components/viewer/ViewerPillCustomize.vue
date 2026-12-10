<script setup lang="ts">
import { MENU_ONLY, PILL_DEFAULT, type PillLayout, reorderPill } from "~/utils/pill-layout"

type Row = { id: string; label: string; icon?: string; kbd?: string }

const open = defineModel<boolean>("open", { required: true })
const layout = defineModel<PillLayout>("layout", { required: true })
const props = defineProps<{ actions: Row[]; reference?: HTMLElement }>()
const emit = defineEmits<{ restoreFocus: [] }>()
const focusReturn = useViewerPopoverReturn(() => emit("restoreFocus"))

const hintId = useId()
const ids = computed(() => props.actions.map((action) => action.id))
const barable = computed(() => props.actions.filter((action) => !MENU_ONLY.includes(action.id)))
const inBar = computed(() => barable.value.filter((action) => layout.value.bar.includes(action.id)).length)
const isDefault = computed(() => JSON.stringify(layout.value) === JSON.stringify(PILL_DEFAULT))
const undo = ref<PillLayout>()
const said = ref("")
watch(open, () => (undo.value = undefined))

function toggle(list: "bar" | "named", id: string, on: boolean) {
  const rest = layout.value[list].filter((other) => other !== id)
  layout.value = { ...layout.value, [list]: on ? [...rest, id] : rest }
}
function move(id: string, to: number) {
  const shown = ids.value.filter((other) => other !== id)
  shown.splice(to, 0, id)
  layout.value = { ...layout.value, order: reorderPill(layout.value.order, shown) }
}
const announce = (row: Row) => (said.value = `${row.label}, ${ids.value.indexOf(row.id) + 1} of ${ids.value.length}`)

async function step(row: Row, by: number, event: KeyboardEvent) {
  const to = ids.value.indexOf(row.id) + by
  if (to < 0 || to >= ids.value.length) return
  const grip = event.currentTarget as HTMLElement
  move(row.id, to)
  announce(row)
  await nextTick()
  grip.focus()
}

const list = useTemplateRef<HTMLElement>("list")
const dragging = ref<Row>()
function grab(row: Row, event: PointerEvent) {
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = row
}
function drag(event: PointerEvent) {
  const row = dragging.value
  if (!row || !list.value) return
  const to = [...list.value.querySelectorAll<HTMLElement>("[data-pill-row]")].filter((other) => {
    const box = other.getBoundingClientRect()
    return other.dataset.pillRow !== row.id && box.top + box.height / 2 < event.clientY
  }).length
  if (to !== ids.value.indexOf(row.id)) move(row.id, to)
}
function release() {
  if (dragging.value) announce(dragging.value)
  dragging.value = undefined
}

function reset() {
  undo.value = layout.value
  layout.value = PILL_DEFAULT
}
function undoReset() {
  if (undo.value) layout.value = undo.value
  undo.value = undefined
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ align: 'center', side: 'top', sideOffset: 8, ...focusReturn }"
    :reference="reference"
    :ui="{
      content:
        'w-[min(22rem,calc(100vw-1rem))] max-h-[min(36rem,calc(100dvh-5rem))] overflow-y-auto overscroll-contain rounded-[12px]',
    }"
  >
    <template #content>
      <section aria-labelledby="pill-customize-title" class="flex flex-col gap-2 p-3" data-pill-customize>
        <div class="flex items-center justify-between gap-2 pl-1">
          <h2 id="pill-customize-title" class="text-sm font-medium text-highlighted">Customize pill</h2>
          <UButton
            aria-label="Close"
            color="neutral"
            icon="i-mingcute-close-line"
            size="xs"
            variant="ghost"
            @click="open = false"
          />
        </div>
        <p class="px-1 text-xs text-pretty text-muted">
          Checked actions show in the bar, the rest in ⋯, in this order. Aa shows the name next to the icon.
        </p>
        <p :id="hintId" class="sr-only">Drag, or press the up and down arrows, to move it.</p>
        <ul ref="list" class="flex flex-col" @pointercancel="release" @pointermove="drag" @pointerup="release">
          <li
            v-for="row in actions"
            :key="row.id"
            class="flex h-9 items-center gap-2 rounded-md pr-1 pointer-coarse:h-11"
            :class="dragging?.id === row.id && 'bg-elevated'"
            :data-pill-row="row.id"
          >
            <button
              :aria-describedby="hintId"
              :aria-label="`Move ${row.label}`"
              class="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-dimmed outline-none hover:text-highlighted focus-visible:ring-2 focus-visible:ring-inverted active:cursor-grabbing pointer-coarse:size-11"
              type="button"
              @keydown.down.prevent="step(row, 1, $event)"
              @keydown.up.prevent="step(row, -1, $event)"
              @pointerdown="grab(row, $event)"
            >
              <UIcon class="size-3.75" name="i-mingcute-menu-line" />
            </button>
            <UCheckbox
              v-if="!MENU_ONLY.includes(row.id)"
              :aria-label="`Show ${row.label} in the bar`"
              :model-value="layout.bar.includes(row.id)"
              @update:model-value="toggle('bar', row.id, $event === true)"
            />
            <UTooltip v-else text="Opens a submenu, so it stays in ⋯">
              <UCheckbox aria-label="Only in ⋯" disabled :model-value="false" />
            </UTooltip>
            <UIcon v-if="row.icon" class="size-3.75 shrink-0 text-muted" :name="row.icon" />
            <span class="min-w-0 flex-1 truncate text-sm">{{ row.label }}</span>
            <UKbd v-if="row.kbd" size="sm" :value="row.kbd" />
            <UButton
              v-if="!MENU_ONLY.includes(row.id)"
              :aria-label="`Show the name ${row.label} in the bar`"
              :aria-pressed="layout.named.includes(row.id)"
              class="min-w-7 shrink-0 justify-center"
              color="neutral"
              label="Aa"
              size="xs"
              :variant="layout.named.includes(row.id) ? 'soft' : 'ghost'"
              @click="toggle('named', row.id, !layout.named.includes(row.id))"
            />
            <span v-else aria-hidden="true" class="w-7 shrink-0" />
          </li>
        </ul>
        <div class="flex items-center justify-between gap-2 border-t border-default pt-2 pl-1">
          <span class="text-xs text-muted tabular-nums">{{ inBar }} of {{ barable.length }} in the bar</span>
          <UButton v-if="undo" color="neutral" label="Undo reset" size="xs" variant="ghost" @click="undoReset" />
          <UButton
            v-else
            color="neutral"
            :disabled="isDefault"
            label="Reset"
            size="xs"
            variant="ghost"
            @click="reset"
          />
        </div>
        <p aria-live="polite" class="sr-only">{{ said }}</p>
      </section>
    </template>
  </UPopover>
</template>
