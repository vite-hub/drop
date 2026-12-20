<script setup lang="ts">
import type { DropComment } from "#shared/types"
import { clock } from "#shared/video-time"
import { mediaSpotFor, readMediaSpots, saveMediaSpot } from "~/lib/media-resume.client"

export type VideoFrame = {
  src: string
  file: File
  at: number
  rect: { left: number; top: number; width: number; height: number }
}

const props = defineProps<{
  src: string
  type?: string
  title: string
  link: string
  start?: number
  resume?: string
  comments?: DropComment[]
  canComment?: boolean
}>()
const emit = defineEmits<{
  frame: [frame: VideoFrame]
  open: [comment: DropComment]
}>()

onMounted(() => import("media-chrome").then(() => customElements.whenDefined("media-time-range").then(placeTrack)))

const video = useTemplateRef<HTMLVideoElement>("video")
const visibility = useDocumentVisibility()
watch(visibility, (state) => {
  const element = video.value
  if (state !== "visible" || !element?.paused || element.readyState < HTMLMediaElement.HAVE_METADATA) return
  const at = element.currentTime
  element.currentTime = at
})

const now = ref(0)
const duration = ref(0)
useEventListener(video, "timeupdate", () => (now.value = video.value?.currentTime ?? 0))
useEventListener(video, "seeked", () => (now.value = video.value?.currentTime ?? 0))
const measure = () => {
  const length = video.value?.duration ?? 0
  duration.value = Number.isFinite(length) ? length : 0
}
useEventListener(video, "durationchange", measure)
onMounted(measure)
onMounted(() => {
  const element = video.value
  now.value = element?.currentTime ?? 0
  if (!element || (props.start === undefined && !props.resume)) return
  const go = () => {
    const at =
      props.start ??
      (props.resume ? mediaSpotFor(readMediaSpots(props.resume), 0, props.src, element.duration) : undefined)
    if (at === undefined) return
    const target = Math.min(at, element.duration || at)
    if (element.currentTime !== target) element.currentTime = target
  }
  if (element.readyState >= HTMLMediaElement.HAVE_METADATA) go()
  else element.addEventListener("loadedmetadata", go, { once: true })
})
let capture: AbortController | undefined
let failed = false
onBeforeUnmount(() => capture?.abort())
useEventListener(
  video,
  "error",
  () => {
    failed = true
    capture?.abort()
  },
  { capture: true },
)
watch(
  () => props.src,
  () => {
    capture?.abort()
    failed = false
    const element = video.value
    if (!element) return
    if (element.readyState < HTMLMediaElement.HAVE_METADATA) return element.load()
    const { currentTime, paused } = element
    element.addEventListener(
      "loadedmetadata",
      () => {
        element.currentTime = Math.min(currentTime, element.duration || currentTime)
        if (!paused) void element.play().catch(() => {})
      },
      { once: true },
    )
    element.load()
  },
  { flush: "post" },
)
let savedAt = 0
function saveSpot(event: Event) {
  const element = video.value
  if (!props.resume || !element) return
  if (event.type === "timeupdate" && performance.now() - savedAt < 2000) return
  savedAt = performance.now()
  saveMediaSpot(props.resume, 0, props.src, event.type === "ended" ? 0 : element.currentTime, element.duration)
}
useEventListener(video, ["timeupdate", "pause", "seeked", "ended"], saveSpot)

const { copy, copied } = useCopy()
const notify = useNotify()
const second = computed(() => Math.floor(now.value))
const linkLabel = computed(() => (second.value ? `Copy link at ${clock(second.value)}` : "Copy link"))
function copyLink() {
  const url = new URL(props.link)
  if (second.value) url.searchParams.set("t", String(second.value))
  else url.searchParams.delete("t")
  void copy(url.href, {
    key: "video-link",
    announce: second.value ? `Link at ${clock(second.value)} copied` : "Link copied",
  })
}

async function seek(element: HTMLVideoElement, at: number, signal: AbortSignal) {
  function wait(event: "loadedmetadata" | "seeked") {
    const { promise, resolve } = Promise.withResolvers<void>()
    element.addEventListener(event, () => resolve(), { once: true, signal })
    signal.addEventListener("abort", () => resolve(), { once: true })
    return promise
  }

  element.pause()
  if (element.readyState < HTMLMediaElement.HAVE_METADATA) await wait("loadedmetadata")
  if (signal.aborted) return
  if (Math.abs(element.currentTime - at) > 0.01 || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    element.currentTime = at
    await wait("seeked")
  }
}

async function pngOf(element: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement("canvas")
  try {
    canvas.width = element.videoWidth
    canvas.height = element.videoHeight
    const context = canvas.getContext("2d")
    if (!context || !canvas.width) throw new Error("The video has no frame to show yet.")
    context.drawImage(element, 0, 0)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The frame couldn't be drawn."))), "image/png"),
    )
  } finally {
    canvas.width = canvas.height = 0
  }
}
const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => resolve(String(reader.result)))
    reader.addEventListener("error", () => reject(reader.error))
    reader.readAsDataURL(blob)
  })

async function frameAt(at?: number): Promise<VideoFrame | null> {
  const element = video.value
  if (!element) return null
  capture?.abort()
  const request = new AbortController()
  capture = request
  try {
    if (!failed && element.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) element.load()
    if (!failed) await seek(element, at ?? element.currentTime, request.signal)
    if (failed) throw new Error("The video couldn't be loaded.")
    if (request.signal.aborted) return null
    const time = element.currentTime
    const blob = await pngOf(element)
    const src = await dataUrl(blob)
    if (request.signal.aborted) return null
    return frameOf(element, time, blob, src)
  } finally {
    request.abort()
    if (capture === request) capture = undefined
  }
}

function frameOf(element: HTMLVideoElement, time: number, blob: Blob, src: string): VideoFrame {
  const box = element.getBoundingClientRect()
  const scale = Math.min(box.width / element.videoWidth, box.height / element.videoHeight)
  const width = element.videoWidth * scale,
    height = element.videoHeight * scale
  return {
    src,
    file: new File([blob], `frame-${clock(time).replaceAll(":", "-")}.png`, { type: "image/png" }),
    at: time,
    rect: { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height },
  }
}

const copiedFrame = ref(false)
const { start: settleFrame } = useTimeoutFn(() => (copiedFrame.value = false), 1400, { immediate: false })
function copyFrame() {
  const element = video.value
  if (!element) return
  element.pause()
  const png = pngOf(element)
  void navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(
    () => {
      copiedFrame.value = true
      settleFrame()
      return notify.done(`Frame at ${clock(element.currentTime)} copied`)
    },
    (error) => {
      reportClientError("copy", error)
      notify.alert("Couldn't copy the frame")
    },
  )
}

const commenting = ref(false)
async function commentOnFrame() {
  if (commenting.value) return
  commenting.value = true
  try {
    const frame = await frameAt()
    if (frame) emit("frame", frame)
  } catch (error) {
    reportClientError("video-frame", error)
    notify.alert("Couldn't take the frame")
  } finally {
    commenting.value = false
  }
}

const markers = computed(() => {
  if (!duration.value) return []
  const bySecond = new Map<number, DropComment[]>()
  for (const comment of props.comments ?? []) {
    if (comment.at === null) continue
    const key = Math.round(comment.at * 10) / 10
    bySecond.set(key, [...(bySecond.get(key) ?? []), comment])
  }
  return [...bySecond].map(([at, comments]) => ({
    at,
    comments,
    left: `${Math.min(100, (at / duration.value) * 100)}%`,
    label: `${clock(at)}: ${comments.map((comment) => `${comment.delivery ? waitingLabel(comment.delivery) : `#${comment.n}`} ${comment.body || "image"}`).join(", ")}`,
  }))
})

const controller = useTemplateRef<HTMLElement>("controller")
const track = ref({ left: 10, width: 0 })
function placeTrack() {
  const host = controller.value
  const range = [...(host?.querySelectorAll("media-time-range") ?? [])].find(
    (item) => item.getBoundingClientRect().width,
  )
  if (!host || !range) return
  const outer = host.getBoundingClientRect(),
    inner = range.getBoundingClientRect()
  track.value = { left: inner.left - outer.left + 10, width: Math.max(0, inner.width - 20) }
}
useResizeObserver(controller, placeTrack)
watch(
  () => markers.value.length,
  () => nextTick(placeTrack),
)

defineExpose({ frameAt })

const variables = {
  "--media-primary-color": "var(--primary)",
  "--media-secondary-color": "var(--background)",
  "--media-text-color": "var(--foreground)",
  "--media-control-hover-background": "var(--accent)",
  "--media-font-family": "var(--font-sans)",
  "--media-range-track-background": "color-mix(in srgb, var(--foreground) 25%, transparent)",
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col bg-elevated px-4 pt-4 pb-28 sm:px-8 sm:pt-8 sm:pb-20">
    <div class="grid min-h-0 flex-1 place-items-center [container-type:size]">
      <div class="flex max-h-full w-full max-w-7xl flex-col gap-2">
        <media-controller
          ref="controller"
          class="@container block min-h-0 w-full overflow-hidden rounded-lg border border-default shadow-lg [--media-background-color:var(--background)] [&[mediaisfullscreen]]:rounded-none [&[mediaisfullscreen]]:border-0 [&[mediaisfullscreen]]:[--media-background-color:#000]"
          :style="variables"
        >
          <video
            ref="video"
            slot="media"
            class="block w-full [aspect-ratio:auto_16/9] in-[[mediaisfullscreen]]:h-full in-[[mediaisfullscreen]]:max-h-none!"
            :class="markers.length ? 'max-h-[calc(100cqh-2.25rem)]' : 'max-h-[100cqh]'"
            :aria-label="title"
            playsinline
            preload="metadata"
          >
            <source :src="src" :type="type" />
          </video>
          <media-control-bar class="w-full @2xl:hidden">
            <media-time-range class="flex-1 px-2.5" />
          </media-control-bar>
          <media-control-bar class="w-full">
            <media-play-button class="p-2.5" />
            <media-seek-backward-button class="hidden p-2.5 @md:inline-flex" seekoffset="10" />
            <media-seek-forward-button class="hidden p-2.5 @md:inline-flex" seekoffset="10" />
            <media-time-range class="hidden flex-1 p-2.5 @2xl:inline-flex" />
            <media-time-display class="mr-auto p-2.5 font-mono tabular-nums @2xl:mr-0" showduration />
            <UiTooltip v-if="canComment" text="Comment on this frame">
              <button
                class="video-action"
                type="button"
                aria-label="Comment on this frame"
                :disabled="commenting"
                @click="commentOnFrame"
              >
                <Icon :name="COMMENT_ICON" class="size-5" />
              </button>
            </UiTooltip>
            <UiTooltip :text="linkLabel">
              <button class="video-action" type="button" :aria-label="linkLabel" @click="copyLink">
                <Icon :name="copied('video-link') ? 'i-mingcute-check-line' : 'i-mingcute-link-line'" class="size-5" />
              </button>
            </UiTooltip>
            <UiTooltip text="Copy frame">
              <button class="video-action" type="button" aria-label="Copy frame" @click="copyFrame">
                <Icon :name="copiedFrame ? 'i-mingcute-check-line' : 'i-mingcute-pic-line'" class="size-5" />
              </button>
            </UiTooltip>
            <media-mute-button class="p-2.5" />
            <media-volume-range class="hidden p-2.5 @2xl:inline-flex" />
            <media-playback-rate-button class="p-2.5" />
            <media-fullscreen-button class="p-2.5" />
          </media-control-bar>
        </media-controller>
        <div
          v-if="markers.length"
          class="relative h-7 shrink-0"
          role="group"
          aria-label="Comments on frames"
          :style="{ marginLeft: `${track.left}px`, width: track.width ? `${track.width}px` : undefined }"
        >
          <UiTooltip v-for="marker in markers" :key="marker.at" :text="marker.label">
            <button
              type="button"
              class="frame-marker"
              :class="{ done: marker.comments.every((comment) => comment.resolved) }"
              :style="{ left: marker.left }"
              :aria-label="`Comment ${marker.label}`"
              @click="emit('open', marker.comments[0]!)"
            >
              <Icon
                v-if="marker.comments.length === 1 && marker.comments[0]!.delivery"
                name="i-mingcute-time-line"
                class="size-3 align-[-2px]"
              />
              <template v-else>{{
                marker.comments.length > 1 ? marker.comments.length : marker.comments[0]!.n
              }}</template>
            </button>
          </UiTooltip>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.video-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.625rem;
  /* media-chrome's own buttons' surface, so the picture doesn't show through the bar. */
  color: var(--media-text-color);
  background: var(--media-control-background, var(--media-secondary-color));
  cursor: pointer;
}
.video-action:hover {
  background: var(--media-control-hover-background);
}
.video-action:disabled {
  opacity: 0.5;
  cursor: progress;
}
.video-action:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
/* Drop's pin (shared/plan-runtime.ts), its sharp corner on the second it's at. */
.frame-marker {
  position: absolute;
  top: 0;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 2px 11px 11px 11px;
  background: var(--primary);
  color: var(--primary-foreground);
  font: 600 10px/22px var(--font-sans);
  font-variant-numeric: tabular-nums;
  box-shadow:
    0 1px 4px rgb(0 0 0 / 0.25),
    0 0 0 2px var(--background);
  cursor: pointer;
  transition: scale 150ms cubic-bezier(0.23, 1, 0.32, 1);
}
.frame-marker:hover {
  scale: 1.1;
}
.frame-marker:active {
  scale: 0.96;
}
.frame-marker.done {
  opacity: 0.55;
  filter: grayscale(1);
}
.frame-marker:focus-visible {
  outline: 2px solid var(--foreground);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .frame-marker {
    transition: none;
  }
}
</style>
