<script setup lang="ts">
import type { DropComment } from "#shared/types"

type Area = { ox: number; oy: number; ow: number; oh: number }

const props = defineProps<{
  src: string
  alt: string
  comments: DropComment[]
  canComment: boolean
  from?: { left: number; top: number; width: number; height: number }
  draft?: Area
}>()
const emit = defineEmits<{
  close: []
  pick: [area: Area, x: number, y: number]
  thread: [id: string, x: number, y: number]
}>()
const aspect = ref(16 / 9)
const root = useTemplateRef<HTMLElement>("root")
const box = useTemplateRef<HTMLElement>("box")
const header = useTemplateRef<HTMLElement>("header")
const backdrop = useTemplateRef<HTMLElement>("backdrop")
const motion = usePreferredReducedMotion()
const animate = computed(() => motion.value !== "reduce")
const shown = ref(!props.from)
onKeyStroke("Escape", () => void close())

onMounted(() => root.value?.focus({ preventScroll: true }))

let popped = false
onMounted(() => history.pushState({ ...history.state, dropLightbox: true }, ""))
useEventListener(window, "popstate", () => {
  popped = true
  void close()
})

async function loaded(event: Event) {
  if (!(event.target instanceof HTMLImageElement)) return
  const { naturalWidth, naturalHeight } = event.target
  if (naturalWidth > 0 && naturalHeight > 0) aspect.value = naturalWidth / naturalHeight
  if (shown.value) return
  await nextTick()
  shown.value = true
  const from = props.from,
    to = box.value?.getBoundingClientRect()
  if (!from || !to?.width || !to.height || !animate.value) return
  const easing = "cubic-bezier(0.22, 1, 0.36, 1)"
  box.value!.animate(
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
      },
      { transformOrigin: "0 0", transform: "none" },
    ],
    { duration: 250, easing },
  )
  for (const el of [header.value, backdrop.value])
    el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing })
}

let closing = false
async function close() {
  if (closing) return
  closing = true
  if (!popped && history.state?.dropLightbox) history.back()
  if (animate.value)
    await root.value
      ?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-in" })
      .finished.catch(() => {})
  emit("close")
}

const drag = ref<{ x: number; y: number; rect: DOMRect; area?: Area } | null>(null)
const at = (value: number, start: number, size: number) =>
  Math.min(1000, Math.max(0, Math.round(((value - start) / size) * 1000)))

function press(event: PointerEvent) {
  if (!props.canComment || event.button !== 0) return
  if (event.currentTarget instanceof Element) event.currentTarget.setPointerCapture(event.pointerId)
  drag.value = { x: event.clientX, y: event.clientY, rect: box.value!.getBoundingClientRect() }
}
function move(event: PointerEvent) {
  const d = drag.value
  if (!d || (!d.area && Math.hypot(event.clientX - d.x, event.clientY - d.y) < 6)) return
  const left = at(Math.min(d.x, event.clientX), d.rect.left, d.rect.width),
    top = at(Math.min(d.y, event.clientY), d.rect.top, d.rect.height)
  d.area = {
    ox: left,
    oy: top,
    ow: at(Math.max(d.x, event.clientX), d.rect.left, d.rect.width) - left,
    oh: at(Math.max(d.y, event.clientY), d.rect.top, d.rect.height) - top,
  }
}
function release(event: PointerEvent) {
  const d = drag.value
  if (!d) return
  drag.value = null
  if (d.area && d.area.ow > 0 && d.area.oh > 0)
    emit("pick", d.area, Math.min(d.x, event.clientX), Math.max(d.y, event.clientY))
  else
    emit(
      "pick",
      { ox: at(d.x, d.rect.left, d.rect.width), oy: at(d.y, d.rect.top, d.rect.height), ow: 0, oh: 0 },
      d.x,
      d.y,
    )
}

const areaStyle = (area: Area) => ({
  left: `${area.ox / 10}%`,
  top: `${area.oy / 10}%`,
  width: `${area.ow / 10}%`,
  height: `${area.oh / 10}%`,
})
const shownDraft = computed(() => drag.value?.area ?? props.draft)
</script>

<template>
  <div
    ref="root"
    :aria-label="alt || 'Image'"
    aria-modal="true"
    class="fixed inset-0 z-30 flex flex-col outline-none"
    role="dialog"
    tabindex="-1"
  >
    <div ref="header" class="flex h-12 shrink-0 items-center gap-2 bg-muted px-3">
      <UiButton aria-label="Close image" icon="i-mingcute-close-line" variant="ghost" @click="close" />
      <span class="truncate text-sm text-muted">{{ alt || "Image" }}</span>
    </div>
    <div class="relative grid min-h-0 flex-1 place-items-center overflow-auto px-6 pb-6">
      <div ref="backdrop" class="absolute inset-0 bg-muted" @click="draft || close()" />
      <div
        ref="box"
        class="relative select-none"
        :class="[!shown && 'invisible', canComment && 'cursor-crosshair touch-none']"
        :style="{ width: `min(100%, 1200px, calc((100dvh - 7.5rem) * ${aspect}))`, aspectRatio: String(aspect) }"
        @pointercancel="drag = null"
        @pointerdown="press"
        @pointermove="move"
        @pointerup="release"
      >
        <img
          :alt="alt"
          class="absolute inset-0 size-full rounded-md border border-default bg-default object-contain"
          draggable="false"
          :src="src"
          @error="shown = true"
          @load="loaded"
        />
        <div
          v-if="shownDraft"
          class="pointer-events-none absolute rounded-[3px] border-2 border-tool bg-tool/15"
          :style="areaStyle(shownDraft)"
        />
        <div v-memo="[comments]" class="pointer-events-none absolute inset-0 contain-layout contain-size">
          <template v-for="comment in comments" :key="comment.id">
            <div
              v-if="comment.ow || comment.oh"
              class="pointer-events-none absolute rounded-[3px]"
              :class="
                comment.resolved ? 'border-[1.5px] border-dashed border-accented' : 'border-2 border-tool bg-tool/15'
              "
              :style="areaStyle(comment)"
            />
            <button
              :aria-label="`Comment ${comment.n}`"
              class="pointer-events-auto absolute grid size-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full font-mono text-[11px] font-medium ring-2 ring-(--ui-bg)"
              :class="comment.resolved ? 'bg-accented text-muted' : 'bg-inverted text-inverted'"
              :style="{ left: `${comment.ox / 10}%`, top: `${comment.oy / 10}%` }"
              type="button"
              @click="(event) => emit('thread', comment.id, event.clientX, event.clientY)"
              @pointerdown.stop
            >
              {{ comment.n }}
            </button>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
