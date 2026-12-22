<script setup lang="ts">
import { parseBuildMeta } from "@vite-hub/forge/build"
import { parseReviewScriptMessage } from "#shared/frame-messages"
import { siteCovers } from "#shared/review"
import type { DropComment, DropDetail } from "#shared/types"
import type { SiteCommentPlace } from "../../utils/comment-outbox"

const props = defineProps<{
  drop: DropDetail
  address: string
  build?: string
  reviewing: boolean
  dockTop?: number
}>()
const emit = defineEmits<{
  close: []
  navigate: [address: URL, initial?: boolean]
  commit: [sha: string]
  comment: []
  browse: []
}>()
const sendAfterPaste = usePasteSend()

const devicePane = useTemplateRef<HTMLElement>("devicePane")
const { bottom: paneBottom } = useElementBounding(devicePane)
const deviceBottom = computed(() =>
  props.dockTop && paneBottom.value ? Math.max(24, paneBottom.value - props.dockTop + 24) : 72,
)

const notify = useNotify()
const state = injectDrop()
const { currentBuild } = injectDropComments()!
const fields = injectSiteCommentFields()!
const capture = useTabCapture()

const typed = ref(props.address)
const src = ref(props.address)
const frameKey = ref(0)
const followsPage = ref(false)
let reported: string | undefined
watch(
  () => props.address,
  (address) => {
    typed.value = address
    if (address !== reported) {
      src.value = address
      frameKey.value++
      followsPage.value = false
    }
    reported = undefined
  },
)
const valid = computed(() => siteCovers(props.drop.siteUrl, typed.value))
function go() {
  if (valid.value) emit("navigate", new URL(typed.value))
}

const appTabs = import.meta.client ? useAppTabs() : undefined
const siteFrame = useTemplateRef<HTMLIFrameElement>("siteFrame")
const { bottom: frameBottom } = useElementBounding(siteFrame)
const dockCover = computed(() => (props.dockTop ? Math.max(0, Math.round(frameBottom.value - props.dockTop)) : 0))
function hello() {
  siteFrame.value?.contentWindow?.postMessage(
    { __drop: true, type: "hello", bar: dockCover.value, keys: appTabs?.keys.value },
    new URL(props.address).origin,
  )
}
watch([dockCover, () => appTabs?.keys.value], hello)
onMounted(() => {
  if (!siteFrame.value?.contentDocument) hello()
})
useEventListener("keydown", (event: KeyboardEvent) => {
  const scroll = frameScrollKey(event)
  if (scroll)
    siteFrame.value?.contentWindow?.postMessage(
      { __drop: true, type: "scroll-key", ...scroll },
      new URL(props.address).origin,
    )
})
const openPalette = usePaletteOpener()
useEventListener("message", (event: MessageEvent) => {
  const frame = siteFrame.value?.contentWindow
  if (!frame || event.source !== frame || event.origin !== new URL(props.address).origin) return
  const message = parseReviewScriptMessage(event.data)
  if (message?.type === "review-ready") hello()
  if (message?.type === "key") {
    if (message.key === "meta_k") openPalette()
    else appTabs?.relay(message.key)
  }
  if (message?.type === "described" && asked?.id === message.id) {
    const { selector, label, imageKey, spot } = message
    asked.answer({ selector, label, imageKey, spot })
  }
  if (message?.type === "location") {
    buildMeta = message.build
    const initial = !followsPage.value
    followsPage.value = true
    const build = parseBuildMeta(message.build)
    if (build) emit("commit", build.commit)
    const url = new URL(event.origin + message.path)
    if (url.href === props.address) return
    reported = url.href
    emit("navigate", url, initial)
  }
})

let buildMeta: string | undefined
type Described = Pick<SiteCommentPlace, "selector" | "label" | "imageKey" | "spot">
let asked: { id: number; answer: (element?: Described) => void } | undefined
let askedId = 0
const describeWait = useTimeoutFn(() => asked?.answer(), 400, { immediate: false })
function describeBox(box: Box): Promise<Described | undefined> {
  const frame = siteFrame.value?.contentWindow
  if (!followsPage.value || !frame) return Promise.resolve(undefined)
  asked?.answer()
  const id = ++askedId
  const rect = { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height }
  return new Promise((resolve) => {
    asked = {
      id,
      answer(element) {
        describeWait.stop()
        asked = undefined
        resolve(element)
      },
    }
    describeWait.start()
    frame.postMessage({ __drop: true, type: "describe", id, rect }, new URL(props.address).origin)
  })
}

type Box = { left: number; top: number; width: number; height: number }
const stage = useTemplateRef("stage")
const capturing = ref(false)
const drawing = computed(() => props.reviewing && !pending.value && !capturing.value)
const box = ref<Box | null>(null)
let from: { x: number; y: number } | null = null
const pending = ref<{
  blob: Blob
  url: string
  box: Box
  size: { width: number; height: number }
  page: string
  build?: DropComment["build"]
  buildMeta?: string
  origin: string
  element: Promise<Described | undefined>
} | null>(null)
const { body: note, images, clear, scope } = injectReviewDraft()!

function point(event: PointerEvent) {
  const el = stage.value!
  const rect = el.getBoundingClientRect()
  const scale = rect.width / (el.offsetWidth || rect.width)
  return {
    x: Math.min(Math.max((event.clientX - rect.left) / scale, 0), el.offsetWidth),
    y: Math.min(Math.max((event.clientY - rect.top) / scale, 0), el.offsetHeight),
  }
}
function down(event: PointerEvent) {
  if (event.button !== 0) return
  if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId)
  from = point(event)
  box.value = { left: from.x, top: from.y, width: 0, height: 0 }
}
function move(event: PointerEvent) {
  if (!from) return
  const to = point(event)
  box.value = {
    left: Math.min(from.x, to.x),
    top: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  }
}
async function up() {
  const drawn = box.value
  from = null
  if (!drawn || drawn.width < 8 || drawn.height < 8) return (box.value = null)
  const el = stage.value!
  const rect = el.getBoundingClientRect()
  const scale = rect.width / (el.offsetWidth || rect.width)
  const visible = {
    left: Math.max(0, rect.left),
    top: Math.max(0, rect.top),
    right: Math.min(innerWidth, rect.right),
    bottom: Math.min(innerHeight, rect.bottom),
  }
  const crop = {
    left: Math.max(0, (visible.left - rect.left) / scale),
    top: Math.max(0, (visible.top - rect.top) / scale),
    width: Math.max(0, (visible.right - visible.left) / scale),
    height: Math.max(0, (visible.bottom - visible.top) / scale),
  }
  if (crop.width < 1 || crop.height < 1) return (box.value = null)
  const element = describeBox(drawn)
  capturing.value = true
  const owner = scope.value
  box.value = null
  try {
    if (!capture.supported()) {
      notify.alert(
        "This browser can't capture the screen",
        "Write a comment without an area, or use the bookmarklet on the site instead.",
      )
      return
    }
    if (!capture.active.value) await capture.start()
    if (!props.reviewing || !capture.active.value) return
    await nextTick()
    await new Promise(requestAnimationFrame)
    const blob = await capture.grab({
      left: visible.left,
      top: visible.top,
      width: visible.right - visible.left,
      height: visible.bottom - visible.top,
    })
    if (scope.value !== owner) return
    const url = new URL(props.address)
    pending.value = {
      blob,
      url: URL.createObjectURL(blob),
      box: { left: drawn.left - crop.left, top: drawn.top - crop.top, width: drawn.width, height: drawn.height },
      size: { width: crop.width, height: crop.height },
      page: (url.pathname + url.search + url.hash).slice(0, 1000),
      build: currentBuild?.(),
      buildMeta,
      origin: url.origin,
      element,
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotAllowedError"))
      notify.fail("Couldn't take the screenshot", error)
  } finally {
    capturing.value = false
  }
}

const { picks, problem, files, remove, open: pickImages, paste, drop: dropImages } = images

function discard() {
  if (pending.value) URL.revokeObjectURL(pending.value.url)
  pending.value = null
}

const thousandths = (value: number, whole: number) => Math.min(1000, Math.max(0, Math.round((value / whole) * 1000)))
const percent = (value: number, whole: number) => `${(value / whole) * 100}%`

function pasted(event: ClipboardEvent) {
  sendAfterPaste(event, { write: (text) => (note.value = text) }, send)
  paste(event)
}
async function send() {
  const shot = pending.value
  if (!shot || !note.value.trim() || fields.missing.value.length || !state) return
  const { box: b, size } = shot
  const ox = thousandths(b.left, size.width),
    oy = thousandths(b.top, size.height)
  const body = note.value.trim()
  const picked = [...files.value]
  const element = await shot.element
  if (pending.value !== shot) return
  clear()
  discard()
  const kept = await state.addSiteComment(
    shot.origin,
    {
      page: shot.page,
      build: shot.build,
      ox,
      oy,
      ow: Math.max(1, Math.min(1000 - ox, thousandths(b.width, size.width))),
      oh: Math.max(1, Math.min(1000 - oy, thousandths(b.height, size.height))),
      viewport: size,
      ...element,
      ...fields.take(),
      environment: {
        viewport: size,
        devicePixelRatio,
        userAgent: navigator.userAgent.slice(0, 512),
        ...(shot.buildMeta && shot.buildMeta.length <= 512 ? { buildMeta: shot.buildMeta } : {}),
      },
    },
    body,
    [shot.blob, ...picked],
  )
  if (kept || pending.value || note.value) return
  pending.value = { ...shot, url: URL.createObjectURL(shot.blob) }
  note.value = body
  images.add(picked)
}

function cancelDrawing() {
  from = null
  box.value = null
}
watch(drawing, (active) => {
  if (!active) cancelDrawing()
})
onBeforeUnmount(discard)
watch(scope, discard, { flush: "sync" })
defineExpose({ capturing, pending: computed(() => Boolean(pending.value)) })
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex min-h-12 shrink-0 items-center gap-1 border-b border-default px-2 sm:gap-2 sm:px-3">
      <UiTooltip text="Review overview">
        <UiButton
          icon="i-mingcute-arrow-left-line"
          variant="ghost"
          aria-label="Review overview"
          :disabled="Boolean(pending) || capturing"
          @click="emit('close')"
        />
      </UiTooltip>
      <span v-if="build" class="hidden font-mono text-xs whitespace-nowrap text-muted sm:inline">{{ build }}</span>
      <form class="min-w-0 flex-1" @submit.prevent="go">
        <UiInput
          v-model="typed"
          :disabled="Boolean(pending) || capturing"
          class="w-full"
          :highlight="!valid"
          icon="i-mingcute-world-2-line"
          size="sm"
          aria-label="Address of the page under review"
          spellcheck="false"
        />
      </form>
      <UiTooltip text="Open page in new tab">
        <UiButton
          aria-label="Open page in new tab"
          external
          icon="i-mingcute-external-link-line"
          target="_blank"
          :to="address"
          variant="ghost"
          ><span class="max-sm:hidden">Open page</span></UiButton
        >
      </UiTooltip>
      <UiButton
        v-if="drop.canComment && !drop.trashedAt && !pending && !capturing"
        :icon="reviewing ? 'i-mingcute-cursor-3-line' : COMMENT_ICON"
        :label="reviewing ? 'Browse' : 'Comment'"
        size="sm"
        :variant="reviewing ? 'outline' : 'solid'"
        @click="reviewing ? emit('browse') : emit('comment')"
      />
    </div>
    <p v-if="!valid" class="border-b border-default px-3 py-1.5 text-xs text-error">
      That address isn't part of this site ({{ drop.siteUrl }}).
    </p>
    <p
      v-else-if="capture.active.value && !capture.exact.value"
      class="border-b border-default px-3 py-1.5 text-xs text-muted"
    >
      You shared a window or a screen, not this tab, so a screenshot may be slightly off or show more than this page.
      Check it before you send.
    </p>

    <div ref="devicePane" class="relative flex min-h-0 flex-1 flex-col bg-muted">
      <ViewerDevice :bottom="deviceBottom" on>
        <div ref="stage" class="relative min-h-0 flex-1">
          <iframe
            ref="siteFrame"
            :key="frameKey"
            class="absolute inset-0 size-full border-0 bg-white"
            referrerpolicy="strict-origin"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
            allow="clipboard-write 'src'"
            :src="src"
            :title="`${drop.title}: the site under review`"
          />
          <div
            v-if="drawing"
            class="absolute inset-0 cursor-crosshair touch-none bg-inverted/5"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="cancelDrawing"
          >
            <div
              v-if="box"
              class="absolute rounded-sm border-2 border-tool bg-tool/15"
              :style="{
                left: `${box.left}px`,
                top: `${box.top}px`,
                width: `${box.width}px`,
                height: `${box.height}px`,
              }"
            />
            <p
              v-else
              class="pointer-events-none absolute top-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-md border border-default bg-default px-3 py-1.5 text-center text-sm text-pretty shadow-sm"
            >
              Write a comment below or drag to include a screenshot.
              <span v-if="!followsPage" class="block text-xs text-muted"
                >If you changed pages, paste the current address above first.</span
              >
            </p>
          </div>
        </div>
      </ViewerDevice>

      <Teleport v-if="pending" defer to="#drop-site-composer">
        <form
          class="space-y-3 overflow-y-auto overscroll-contain p-3"
          @dragover.prevent
          @drop="dropImages"
          @submit.prevent="send"
        >
          <div class="relative overflow-hidden rounded-md border border-default">
            <img :alt="`Screenshot of ${pending.page}`" class="block w-full" :src="pending.url" />
            <span
              class="absolute rounded-sm border-2 border-tool bg-tool/15"
              :style="{
                left: percent(pending.box.left, pending.size.width),
                top: percent(pending.box.top, pending.size.height),
                width: percent(pending.box.width, pending.size.width),
                height: percent(pending.box.height, pending.size.height),
              }"
            />
          </div>
          <UiTextarea
            v-model="note"
            aria-label="Comment"
            autofocus
            class="w-full"
            placeholder="What should change here?"
            :rows="3"
            :ui="{ base: 'field-sizing-content min-h-[calc(3lh+--spacing(3))] max-h-[calc(8lh+--spacing(3))]' }"
            @keydown.meta.enter="send"
            @keydown.ctrl.enter="send"
            @paste="pasted"
          />
          <LazyViewerCommentFields />
          <ViewerImagePicks :picks="picks" @remove="remove" />
          <p v-if="problem" class="text-xs text-error" role="alert">{{ problem }}</p>
          <div class="flex justify-end gap-2">
            <UiTooltip text="Add images">
              <UiButton
                aria-label="Add images"
                class="mr-auto"
                icon="i-mingcute-pic-line"
                variant="ghost"
                @click="pickImages"
              />
            </UiTooltip>
            <UiButton
              class="hidden in-[#drop-comments]:inline-flex"
              label="Remove area"
              variant="ghost"
              @click="discard"
            />
            <UiButton :disabled="!note.trim() || fields.missing.value.length > 0" label="Send" type="submit" />
          </div>
        </form>
      </Teleport>
    </div>
  </div>
</template>
