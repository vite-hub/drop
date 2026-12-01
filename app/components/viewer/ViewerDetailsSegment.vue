<script setup lang="ts">
export type DetailsAction = {
  id: string
  label: string
  icon: string
  kbd?: string
  destructive?: boolean
  pressed?: boolean
  to?: string | { path: string; query?: Record<string, string> }
  press?: (event: MouseEvent) => void
}

const open = defineModel<boolean>("open", { required: true })
const pop = defineModel<boolean>("pop", { required: true })
const props = defineProps<{
  chip?: string
  details: boolean
  history: boolean
  width?: string
  actions: DetailsAction[]
}>()
const emit = defineEmits<{ width: [] }>()

const popOpen = computed({ get: () => open.value && pop.value, set: (value: boolean) => (pop.value = value) })
const chipLabel = computed(() => {
  const what = props.details && props.history ? "Details and history" : props.history ? "History" : "Details"
  return `${what}, ${props.chip}`
})
const main = computed(() => props.actions.filter((action) => !action.destructive))
const danger = computed(() => props.actions.filter((action) => action.destructive))
watch(open, (value) => !value && (pop.value = false))
const grown = ref(false)
const reduced = usePreferredReducedMotion()
const growing = useTimeoutFn(
  () => (grown.value = true),
  () => (reduced.value === "reduce" ? 0 : 260),
  {
    immediate: false,
  },
)
watch(open, (value) => {
  growing.stop()
  grown.value = false
  if (value) growing.start()
})

const chipClass =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-toned tabular-nums transition-colors hover:bg-elevated hover:text-highlighted aria-expanded:bg-inverted aria-expanded:text-inverted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
const square =
  "grid size-7 shrink-0 place-items-center rounded-md text-toned transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted active:scale-96 motion-reduce:active:scale-100"
const popoverUi = {
  content: "w-[min(24rem,calc(100vw-1rem))] max-h-[min(32rem,70dvh)] overflow-y-auto overscroll-contain",
}
</script>

<template>
  <div
    id="drop-details"
    class="grid min-w-0 max-w-full transition-[grid-template-columns,visibility] duration-250 ease-[cubic-bezier(.23,1,.32,1)] motion-reduce:transition-none max-sm:order-first max-sm:basis-full"
    :class="open ? 'grid-cols-[1fr]' : 'invisible grid-cols-[0fr] max-sm:hidden'"
    :inert="!open"
    role="group"
    aria-label="Details and actions"
  >
    <div
      class="flex min-w-0 items-center justify-center gap-0.5 overflow-hidden transition-opacity duration-150 motion-reduce:transition-none max-sm:pb-0.5"
      :class="[
        open ? 'opacity-100 delay-75' : 'opacity-0',
        grown ? 'flex-wrap' : 'flex-nowrap [&_[role=group]]:flex-nowrap',
      ]"
    >
      <span aria-hidden="true" class="mx-1 h-4 w-px shrink-0 bg-(--ui-border) max-sm:hidden" />
      <slot name="tools" />
      <span v-if="$slots.tools" aria-hidden="true" class="w-1 shrink-0" />
      <slot name="lifetime" />
      <UPopover v-if="chip" v-model:open="popOpen" :content="{ side: 'top', sideOffset: 10 }" :ui="popoverUi">
        <button
          :aria-keyshortcuts="history ? 'H' : undefined"
          :aria-label="chipLabel"
          :class="chipClass"
          data-usage="details"
          type="button"
        >
          <UIcon :name="history ? 'i-mingcute-history-line' : 'i-mingcute-document-2-line'" class="size-3.5" />{{
            chip
          }}
        </button>
        <template #content>
          <div class="divide-y divide-default">
            <slot v-if="details" name="details" />
            <slot v-if="history" name="history" />
          </div>
        </template>
      </UPopover>
      <UTooltip v-if="width" text="Reading width" :kbds="['W']" :content="{ side: 'top', sideOffset: 8 }">
        <button aria-keyshortcuts="W" :class="chipClass" data-usage="width" type="button" @click="emit('width')">
          <UIcon name="i-mingcute-text-line" class="size-3.5" /><span class="sr-only">Reading width: </span>{{ width }}
        </button>
      </UTooltip>
      <span v-if="main.length" aria-hidden="true" class="w-1 shrink-0" />
      <UTooltip
        v-for="action in main"
        :key="action.id"
        :text="action.label"
        :kbds="action.kbd ? [action.kbd] : undefined"
        :content="{ side: 'top', sideOffset: 8 }"
      >
        <NuxtLink v-if="action.to" :aria-label="action.label" :class="square" :data-usage="action.id" :to="action.to">
          <UIcon :name="action.icon" class="size-4" />
        </NuxtLink>
        <button
          v-else
          :aria-label="action.label"
          :aria-pressed="action.pressed"
          :class="square"
          :data-usage="action.id"
          type="button"
          @click="action.press?.($event)"
        >
          <UIcon :name="action.icon" class="size-4" />
        </button>
      </UTooltip>
      <template v-if="danger.length">
        <span aria-hidden="true" class="mx-1 h-4 w-px shrink-0 bg-(--ui-border)" />
        <UTooltip
          v-for="action in danger"
          :key="action.id"
          :text="action.label"
          :content="{ side: 'top', sideOffset: 8 }"
        >
          <button
            :aria-label="action.label"
            :class="[square, 'hover:text-error']"
            :data-usage="action.id"
            type="button"
            @click="action.press?.($event)"
          >
            <UIcon :name="action.icon" class="size-4" />
          </button>
        </UTooltip>
      </template>
    </div>
  </div>
  <UTooltip :disabled="open" text="More" :kbds="['I']" :content="{ side: 'top', sideOffset: 8 }">
    <button
      aria-controls="drop-details"
      :aria-expanded="open"
      aria-keyshortcuts="I"
      :aria-label="open ? 'Close' : 'More'"
      :class="[square, open && 'bg-inverted text-inverted hover:bg-inverted hover:text-inverted']"
      data-usage="more"
      type="button"
      @click="open = !open"
    >
      <UIcon
        name="i-mingcute-add-line"
        mode="svg"
        class="size-4 transition-[rotate] duration-250 ease-[cubic-bezier(.23,1,.32,1)] motion-reduce:transition-none"
        :class="open ? 'rotate-45' : '[shape-rendering:crispEdges]'"
      />
    </button>
  </UTooltip>
</template>
