<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = defineProps<{
  folder: string
  list: { to: string; items: FolderReviewItem[]; link: (item: FolderReviewItem) => string }
  at: number
  owner?: boolean
}>()
const emit = defineEmits<{ close: []; pick: [event: MouseEvent, index: number] }>()
const viewport = useTemplateRef<HTMLElement>("viewport")
const { width, height } = useElementSize(viewport)
const columns = computed(() => Math.ceil(Math.sqrt(props.list.items.length)))
const fit = computed(() =>
  Math.min(
    1,
    width.value / (columns.value * 352),
    height.value / (Math.ceil(props.list.items.length / columns.value) * 264),
  ),
)
const camera = useLocalStorage(
  `drop-folder-canvas:${props.list.to}`,
  { x: 0, y: 0, zoom: 0 },
  { listenToStorageChanges: false },
)
const scale = computed(() => camera.value.zoom || fit.value)
function zoom(factor: number, x = 0, y = 0) {
  const next = Math.max(fit.value / 2, Math.min(4, scale.value * factor))
  const ratio = next / scale.value
  camera.value = { x: x + (camera.value.x - x) * ratio, y: y + (camera.value.y - y) * ratio, zoom: next }
}
function wheel(event: WheelEvent) {
  const box = viewport.value!.getBoundingClientRect()
  zoom(
    Math.exp(-event.deltaY * 0.002),
    event.clientX - box.left - box.width / 2,
    event.clientY - box.top - box.height / 2,
  )
}
let drag: { id: number; x: number; y: number } | undefined
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  drag = { id: event.pointerId, x: event.clientX - camera.value.x, y: event.clientY - camera.value.y }
  if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId)
}
function pan(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  const x = event.clientX - drag.x
  const y = event.clientY - drag.y
  if (!viewport.value!.hasPointerCapture(event.pointerId)) {
    if (Math.hypot(x - camera.value.x, y - camera.value.y) < 5) return
    viewport.value!.setPointerCapture(event.pointerId)
  }
  camera.value = { x, y, zoom: scale.value }
}
function select(event: MouseEvent, index: number) {
  emit("pick", event, index)
  if (event.defaultPrevented) emit("close")
}
</script>

<template>
  <UiModal fullscreen :title="folder" @update:open="emit('close')">
    <template #content>
      <div class="flex items-center gap-2 px-4 py-2">
        <span class="mr-auto truncate text-sm font-medium">{{ folder }}</span>
        <UiButton aria-label="Zoom out" icon="i-mingcute-minimize-line" variant="ghost" @click="zoom(0.8)" />
        <span class="text-xs tabular-nums">{{ Math.round(scale * 100) }}%</span>
        <UiButton aria-label="Zoom in" icon="i-mingcute-add-line" variant="ghost" @click="zoom(1.25)" />
        <UiButton variant="ghost" @click="camera = { x: 0, y: 0, zoom: 0 }">Fit</UiButton>
        <UiButton
          autofocus
          aria-label="Close canvas"
          icon="i-mingcute-close-line"
          variant="ghost"
          @click="emit('close')"
        />
      </div>
      <div
        ref="viewport"
        class="relative min-h-0 flex-1 cursor-grab touch-none overflow-clip bg-elevated select-none active:cursor-grabbing"
        @pointerdown="start"
        @pointermove="pan"
        @pointerup="drag = undefined"
        @pointercancel="drag = undefined"
        @wheel.prevent="wheel"
      >
        <div
          class="absolute top-1/2 left-1/2 grid gap-8"
          :style="{
            gridTemplateColumns: `repeat(${columns}, 320px)`,
            transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px) scale(${scale})`,
          }"
        >
          <NuxtLink
            v-for="(item, index) in list.items"
            :key="item.id"
            :to="list.link(item)"
            :aria-current="index === at ? 'page' : undefined"
            :aria-label="item.title"
            draggable="false"
            class="rounded-xl bg-default shadow-sm ring-1 ring-default hover:ring-2 focus-visible:outline-2 aria-[current=page]:ring-2 aria-[current=page]:ring-primary"
            @click="select($event, index)"
          >
            <div class="pointer-events-none h-[200px] overflow-hidden rounded-t-xl">
              <ViewerFolderCard v-if="owner" :item="item" />
              <DropPreview v-else :kind="item.kind" :thumbnail="item.thumbnail" :title="item.title" />
            </div>
            <span class="block truncate px-3 text-sm leading-8 font-medium">{{ item.title }}</span>
          </NuxtLink>
        </div>
      </div>
    </template>
  </UiModal>
</template>
