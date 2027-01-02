import { writtenBy } from "#shared/agents"
import type * as DocumentsModule from "#shared/documents"
import { DOC_WIDTHS, type DocWidth } from "#shared/doc-width"
import type { EditPoint, FrameMessage } from "#shared/frame-messages"
import type * as PlanRuntime from "#shared/plan-runtime"
import { loadPicker, PROTOTYPE } from "#shared/prototype-picker"
import type * as ProjectBundle from "#shared/project-bundle"
import { appLocation, appPageFor, appStaticPageFor } from "#shared/project-url"
import type { DropComment, DropDetail, DropRuntimeError } from "#shared/types"
import type { ViewerTool } from "~/composables/useViewerAnnotations"
import type { Presence } from "~/composables/usePresence"
import type { FrameBox } from "./useDropFrame"
import { readMediaSpots, saveMediaSpot } from "../lib/media-resume.client"
import { retryingLoad } from "../lib/retry-load"

function cachedLoader<T>(load: () => Promise<T>) {
  let cached: T | undefined
  let loading: Promise<T> | undefined
  return {
    get: () => cached,
    load: () =>
      cached
        ? Promise.resolve(cached)
        : (loading ??= load()
            .then((mod) => (cached = mod))
            .catch((error) => {
              loading = undefined
              throw error
            })),
  }
}

const planRuntimeLoader = cachedLoader<typeof PlanRuntime>(() => import("#shared/plan-runtime"))
const documentsLoader = cachedLoader<typeof DocumentsModule>(() => import("#shared/documents"))
const projectBundleLoader = cachedLoader<typeof ProjectBundle>(() => import("#shared/project-bundle"))

type RuntimeReport = {
  kind: Extract<FrameMessage, { type: "runtime-error" }>["kind"]
  message: string
  source?: string
  page?: string
}

export type ViewerVariants = Omit<Extract<FrameMessage, { type: "variants" }>, "type">
export type ReadEditPoint = () => Promise<EditPoint | undefined>
export type EditPreviewTarget = (text?: string, caret?: number, key?: string) => void
export type DraftTarget = Extract<FrameMessage, { type: "draft-open" }>["write"]
export type DraftPlace = {
  left: number
  top: number
  width: number
  scale: number
  clip: { top: number; bottom: number }
}
export type PickerCommand =
  | "show"
  | "prev"
  | "next"
  | "canvas"
  | "zoom-in"
  | "zoom-out"
  | "fit"
  | "reset"
  | "layout"
  | "move"
  | "hand"
  | "hold"
  | "release"

export function useViewerFrame(options: {
  drop: Ref<DropDetail>
  frame: Readonly<Ref<HTMLIFrameElement | null>>
  app: ReturnType<typeof useAppFiles>
  pinned: Ref<DropComment[]>
  inset: Ref<number>
  bottom: Ref<number>
  width: Ref<DocWidth>
  zen?: Ref<boolean>
  annotations: ReturnType<typeof useViewerAnnotations>
  draft?: () => boolean
  comments?: Ref<{ style: "card" | "pin"; me: { name: string; image: string | null } | null; only: string[] }>
  clickComments?: Ref<boolean>
  activeThread?: Ref<string | null>
  threadOverCard?: Ref<boolean>
  variantBar?: boolean
  variants?: Ref<ViewerVariants | null>
  arrow?: (key: "ArrowLeft" | "ArrowRight") => void
  swipe?: Ref<boolean>
  touch?: (message: Extract<FrameMessage, { type: "touch" }>, box: FrameBox) => void
  menu?: Ref<boolean>
  menuAt?: (x: number, y: number, at: { x: number; y: number }) => void
  pull?: Ref<number>
  pulled?: (message: Extract<FrameMessage, { type: "pull" }>, box: FrameBox) => void
  shortcut?: (key: string, tool?: ViewerTool) => boolean
  skipLegacyShortcut?: (key: string, tool?: ViewerTool) => boolean
  viewerShortcuts?: () => { keys: string[]; undo: boolean }
  viewerShortcut?: (key: string) => void
  presence?: Presence
  unreadMessages?: Ref<Set<string>>
  neighbours?: () => readonly DropDetail[]
  heading?: (id: string, copy: boolean) => void
  question?: (message: Extract<FrameMessage, { type: "question" | "question-input" }>) => void
  tour?: (href: string) => void
  questions?: (placed: string[], shown: string[]) => void
  editable?: Ref<boolean>
  editLayout?: (layout: Extract<FrameMessage, { type: "edit-layout" }>) => void
  editAt?: (point: ReadEditPoint, preview: EditPreviewTarget) => void
  draftPrompt?: (id: string) => void
  draftMode?: Ref<boolean>
  draftOpen?: (open: { write: DraftTarget; source: string; place: DraftPlace }) => void
  draftMove?: (place: DraftPlace) => void
  draftAct?: (act: Extract<FrameMessage, { type: "draft-act" }>["act"], id: string) => void
  draftTools?: Ref<boolean>
  draftComments?: Ref<boolean>
  docAction?: (action: "markdown" | "download" | "pdf" | "comments") => void
  docIntent?: (what: "markdown" | "folder") => void
  docCopied?: (ok: boolean, error?: string) => void
  openDrop?: (id: string) => void
  palette?: () => void
  toggleZen?: () => void
  escape?: () => boolean
  errors?: Ref<DropRuntimeError[]>
}) {
  const {
    drop,
    app: { files, pages, page, location },
    annotations,
  } = options
  const { copy } = useCopy()
  const colorMode = useColorMode()
  const mounted = useMounted()
  const dark = computed(() => colorMode.value === "dark")
  const isApp = computed(() => drop.value.kind === "app")
  const viewerKeysAllowed = () => drop.value.kind === "markdown" || drop.value.kind === "image"
  const mediaPath = computed(() => (isApp.value ? location.value.replace(/[?#].*$/s, "") : null))
  const mediaScope = computed(() => {
    const path = mediaPath.value
    const pageKey = path === null ? null : (appStaticPageFor(pages.value, path) ?? path)
    return JSON.stringify([drop.value.id, pageKey])
  })
  const trashed = computed(() => drop.value.trashedAt !== null)

  const serverApp = computed(() => Boolean(drop.value.serverOrigin))
  const planRuntime = shallowRef(planRuntimeLoader.get())
  const documentsModule = shallowRef(documentsLoader.get())
  const projectBundle = shallowRef(projectBundleLoader.get())
  const ensurePlanRuntime = retryingLoad(() => planRuntimeLoader.load().then((mod) => (planRuntime.value = mod)), {
    ready: () => {},
    failed: (error) => reportClientError("frame-runtime", error, { drop: drop.value.id }),
  })
  const ensureDocuments = retryingLoad(() => documentsLoader.load().then((mod) => (documentsModule.value = mod)), {
    ready: () => {},
    failed: (error) => reportClientError("frame-documents", error, { drop: drop.value.id }),
  })
  const ensureProjectBundle = retryingLoad(
    () => projectBundleLoader.load().then((mod) => (projectBundle.value = mod)),
    {
      ready: () => {},
      failed: (error) => reportClientError("frame-project", error, { drop: drop.value.id }),
    },
  )
  const ensureAppRuntime = () => Promise.all([ensurePlanRuntime(), ensureProjectBundle()]).then(([a, b]) => a && b)
  const ensureDocumentRuntime = () => Promise.all([ensurePlanRuntime(), ensureDocuments()]).then(([a, b]) => a && b)
  watch(
    [mounted, () => drop.value.kind, serverApp],
    ([isMounted, kind, isServerApp]) => {
      if (!isMounted || isServerApp) return
      if (kind === "app") void ensureAppRuntime()
      else if (kind === "html") void ensurePlanRuntime()
      else if (kind === "markdown" || kind === "image" || kind === "file") void ensureDocumentRuntime()
    },
    { immediate: true },
  )

  let imagePage: { id: string; dark: boolean; shown?: Blob } | undefined
  const imageBlob = shallowRef<Blob>()
  const imageFailed = ref(false)
  onMounted(() =>
    watch(
      () => (drop.value.kind === "image" ? drop.value.url : undefined),
      async (url) => {
        imageFailed.value = false
        if (!url || imagePage?.id !== drop.value.id) imageBlob.value = undefined
        if (!url) return
        const blob =
          (await takePrefetched<Blob>(keys.image(url))) ??
          (await readKept(keys.image(url), () => $fetch<Blob>(url, { responseType: "blob" })).catch(
            (error: unknown) => {
              reportClientError("image-load", error, { drop: drop.value.id })
              return undefined
            },
          ))
        if (drop.value.url === url) {
          imageBlob.value = blob
          imageFailed.value = !blob
        }
      },
      { immediate: true },
    ),
  )

  const attached = useAttachmentData(drop)

  let startInset = 0
  watch(options.inset, (value) => (startInset = value), { immediate: true, flush: "sync" })
  let startWidth: DocWidth = "readable"
  watch(options.width, (value) => (startWidth = value), { immediate: true, flush: "sync" })
  let startZen = false
  watch(
    () => options.zen?.value ?? false,
    (value) => (startZen = value),
    { immediate: true, flush: "sync" },
  )
  const variantBar = (html: string, { id, version } = drop.value) =>
    options.variantBar && html && planRuntime.value ? planRuntime.value.withVariantBar(html, `${id}@${version}`) : html
  const readPages = shallowRef(new Map<string, string | null>())
  watch([() => drop.value.id, () => drop.value.version], () => {
    readPages.value = new Map()
  })
  const unread = (path: string) =>
    !!drop.value.contentGrant &&
    pages.value.includes(path) &&
    files.value[path] === undefined &&
    !readPages.value.has(path)
  const isPrototype = computed(() => {
    const source = isApp.value ? (readPages.value.get(page.value) ?? files.value[page.value]) : drop.value.content
    return !drop.value.server && (isApp.value || drop.value.kind === "html") && PROTOTYPE.test(source ?? "")
  })
  const pickerLoaded = shallowRef(false)
  const startPicker = retryingLoad(loadPicker, {
    ready: () => (pickerLoaded.value = true),
    failed: (error) => reportClientError("prototype-picker", error, { drop: drop.value.id }),
  })
  watchEffect(() => {
    if (mounted.value && isPrototype.value && !pickerLoaded.value) void startPicker()
  })
  function waitsForPicker(html: string) {
    if (!planRuntime.value?.awaitsPicker(html)) return false
    void startPicker()
    return !pickerLoaded.value
  }
  function projectDocument(path: string) {
    if (!projectBundle.value) return ""
    const html = readPages.value.get(path)
    const source = html != null ? { ...files.value, [path]: html } : files.value
    return projectBundle.value.buildProjectDocument(source, path)
  }
  function appDocument(path: string) {
    if (unread(path) || !planRuntime.value || !projectBundle.value) return ""
    const document = projectDocument(path)
    return waitsForPicker(document) ? "" : planRuntime.value.injectRuntime(document, dark.value, startInset, true)
  }
  const content = computed(() => frameContent())
  const kept = shallowRef<{ id: string; content: string } | null>(null)
  let built: { id: string; content: string } | null = null
  const srcdoc = computed<string>((loaded) => {
    const shown = { id: drop.value.id, content: content.value }
    const same = (doc: typeof built) => doc && doc.id === shown.id && doc.content === shown.content
    if (loaded !== undefined && (same(kept.value) || same(built))) return loaded
    built = shown
    return variantBar(shown.content)
  })
  const url = useRequestURL()
  const docBody = computed(() => {
    if (drop.value.kind !== "markdown") return ""
    if (attached.deferred.value) return deferAttachments(drop.value, url)
    return attached.ready.value ? attached.inline(drop.value.html ?? "") : ""
  })
  function markdownDocument(markdown: DropDetail, body = deferAttachments(markdown, url)) {
    if (!documentsModule.value) return ""
    return documentsModule.value.planDocument(
      "markdown",
      markdown.content ?? "",
      dark.value,
      body,
      startInset,
      startWidth,
      startZen,
      globalThis.location?.origin,
    )
  }
  function frameContent() {
    const { kind } = drop.value
    if (!mounted.value || kind === "folder" || kind === "site" || kind === "board" || kind === "link") return ""
    if (kind === "app") return appDocument(page.value)
    if (!planRuntime.value) return ""
    if (kind === "html") {
      if (!attached.ready.value) return built?.id === drop.value.id ? built.content : ""
      const source = attached.inline(drop.value.content ?? "")
      if (waitsForPicker(source)) return ""
      return planRuntime.value.injectRuntime(source, dark.value, startInset, true, globalThis.location?.origin)
    }
    if (!documentsModule.value) return ""
    if (kind === "image") {
      if (imagePage?.id !== drop.value.id || imagePage.dark !== dark.value) {
        if (!imageBlob.value) return ""
        imagePage = { id: drop.value.id, dark: dark.value }
      }
      return documentsModule.value.planDocument("image", "", dark.value, "", startInset)
    }
    if (attached.deferred.value) return markdownDocument(drop.value, docBody.value)
    if (!attached.ready.value) return ""
    const source = attached.inline(drop.value.content ?? "")
    return documentsModule.value.planDocument(
      kind,
      source,
      dark.value,
      attached.inline(drop.value.html ?? ""),
      startInset,
      startWidth,
      startZen,
      globalThis.location?.origin,
    )
  }

  const contentOrigin = computed(() => drop.value.contentOrigin)
  const hostUrl = () => (contentOrigin.value ? contentOrigin.value + (isApp.value ? location.value : "/") : undefined)
  const frameSrc = ref(hostUrl())
  const frameKey = ref(0)
  let spareBuilds = 0
  const spareCache = new Map<
    string,
    { cacheKey: string; build: number; html: string | undefined; content: string | undefined; srcdoc: string }
  >()
  const docFrames = useDocFrames(
    () => {
      const { id } = drop.value
      if (contentOrigin.value)
        return frameSrc.value
          ? { id, src: frameSrc.value, place: isApp.value ? location.value : frameSrc.value, rev: frameKey.value }
          : null
      return srcdoc.value
        ? {
            id,
            srcdoc: srcdoc.value,
            inlineAuthored: (isApp.value || drop.value.kind === "html") && !isPrototype.value,
            ...(isApp.value ? { place: page.value } : {}),
          }
        : null
    },
    () => {
      if (!mounted.value || drop.value.kind !== "markdown" || !documentsModule.value || !planRuntime.value) return []
      const neighbours = options.neighbours?.() ?? []
      const keep = new Set<string>()
      const spares: { id: string; cacheKey: string; srcdoc: string }[] = []
      for (const next of neighbours) {
        if (next.kind !== "markdown" || next.contentOrigin) continue
        keep.add(next.id)
        const cacheKey = `${next.id}\0${next.version}\0${dark.value ? 1 : 0}\0${startWidth}\0${startZen ? 1 : 0}\0${startInset}\0${options.variantBar ? 1 : 0}`
        let cached = spareCache.get(next.id)
        if (!cached || cached.cacheKey !== cacheKey || cached.html !== next.html || cached.content !== next.content) {
          const builtDoc = variantBar(markdownDocument(next), next)
          if (!builtDoc) continue
          cached = { cacheKey, build: ++spareBuilds, html: next.html, content: next.content, srcdoc: builtDoc }
          spareCache.set(next.id, cached)
        }
        spares.push({ id: next.id, cacheKey: `${cached.cacheKey}\0${cached.build}`, srcdoc: cached.srcdoc })
      }
      for (const id of spareCache.keys()) if (!keep.has(id)) spareCache.delete(id)
      return spares
    },
    () => {
      const view = options.variantBar ? canvasViewOn(globalThis.location?.hash ?? "", drop.value.version) : null
      return view ? [{ type: "picker", do: "view", hash: view }] : []
    },
  )
  const frame = computed(() => options.frame.value ?? docFrames.element.value)
  let frameDocument = ""
  let frameLocation = ""
  let asked = false
  function reloadFrame() {
    frameSrc.value = hostUrl()
    frameKey.value++
    asked = false
  }
  function openPath(path: string) {
    if (!contentOrigin.value) return
    frameSrc.value = contentOrigin.value + path
    frameKey.value++
    asked = false
  }

  function followFrame(path: string) {
    if (!isApp.value) return
    const at = appLocation(path)
    if (at === null) return
    frameLocation = at
    location.value = at
  }

  const variants = options.variants ?? shallowRef<ViewerVariants | null>(null)
  const picker = (command: PickerCommand, index?: number) => send({ type: "picker", do: command, index })

  const frameTool = ref<ViewerTool>("browse")
  const held = () => !ready.value || annotations.frameTool.value === "browse" || frameTool.value !== "browse"
  async function whenHeld() {
    if (held()) return
    await until(frameTool).toMatch(held, { timeout: 400 })
  }

  const unplaced = ref(new Set<string>())

  let runtimeReports: { id: string; version: number; errors: RuntimeReport[] } | null = null
  async function postRuntimeReports({ id, version, errors }: { id: string; version: number; errors: RuntimeReport[] }) {
    const stored = await $fetch<{ errors: DropRuntimeError[] } | undefined>(`/api/drops/${id}/errors`, {
      method: "POST",
      body: { version, errors: errors.slice(0, 20) },
    }).catch((error: unknown) => reportClientError("runtime-errors", error, { drop: id }))
    if (stored && options.errors && drop.value.id === id && drop.value.version === version)
      options.errors.value = stored.errors
  }
  let runtimeReportQueue = Promise.resolve()
  function sendRuntimeReports() {
    const batch = runtimeReports
    runtimeReports = null
    if (batch) runtimeReportQueue = runtimeReportQueue.then(() => postRuntimeReports(batch))
    return runtimeReportQueue
  }
  const flushRuntimeReports = useDebounceFn(sendRuntimeReports, 2000)

  const embeds = useDocEmbeds(drop, attached, dark)

  const reading = new Map<string, string[]>()
  watch([frameKey, frame, () => drop.value.id, () => drop.value.version], () => reading.clear(), {
    flush: "sync",
  })

  async function answerFrames(path: string, ids: string[]) {
    const { id, version } = drop.value
    const key = frameKey.value
    const shown = frame.value
    const current = () =>
      frame.value === shown && frameKey.value === key && drop.value.id === id && drop.value.version === version
    if (!planRuntime.value || !projectBundle.value) {
      if (!(await ensureAppRuntime()) || !current()) return
    }
    const document = projectDocument(path)
    if (planRuntime.value!.awaitsPicker(document)) {
      if (!(await startPicker()) || !current()) return
    }
    const html = planRuntime.value!.injectRuntime(document, dark.value, startInset, true)
    for (const target of ids) send({ type: "document", id: target, html })
  }

  function sendDocument(grant?: string) {
    const reply = () => {
      asked = true
      frameDocument = srcdoc.value
      if (drop.value.kind === "html" && !frameDocument) {
        if (!planRuntime.value) void ensurePlanRuntime()
        if (isPrototype.value && !pickerLoaded.value) void startPicker()
        return
      }
      send({ type: "document", html: frameDocument, ...(grant !== undefined ? { grant } : {}) })
    }
    if (
      drop.value.kind === "html" ||
      (planRuntime.value && (isApp.value ? projectBundle.value : documentsModule.value))
    )
      return reply()
    const { id, version } = drop.value
    const key = frameKey.value
    const shown = frame.value
    const load = isApp.value ? ensureAppRuntime() : ensureDocumentRuntime()
    void (async () => {
      if (
        !(await load) ||
        frame.value !== shown ||
        frameKey.value !== key ||
        drop.value.id !== id ||
        drop.value.version !== version
      )
        return
      if (isApp.value && unread(page.value)) return
      reply()
    })()
  }

  const isDraft = () => options.draft?.() ?? false
  const draftFrame = ref(false)
  watch(isDraft, (draft) => draft && (draftFrame.value = true), { immediate: true, flush: "sync" })
  watch([isDraft, content], ([draft, html], [wasDraft, before]) => {
    if (!draft && wasDraft && html === before) draftFrame.value = false
  })
  const quiz = useViewerQuiz(
    drop,
    (message) => send(message),
    () => isDraft() || draftFrame.value,
  )
  const toast = useToast()
  let checkingPng = false
  async function offerPng({ name, image }: Extract<FrameMessage, { type: "download-png" }>) {
    if (drop.value.kind !== "html" || checkingPng) return
    const shown = frame.value
    const key = frameKey.value
    const { id, version } = drop.value
    const current = () =>
      shown?.isConnected &&
      frame.value === shown &&
      frameKey.value === key &&
      drop.value.id === id &&
      drop.value.version === version
    checkingPng = true
    try {
      if (!(await isFramePng(image)) || !current()) return
      toast.add({
        id: `page-png:${id}:${version}`,
        title: "Save the PNG from this page?",
        actions: [
          {
            label: "Save PNG",
            onClick: () => {
              if (current()) saveFramePng(image, name)
            },
          },
        ],
      })
    } finally {
      checkingPng = false
    }
  }
  const restoreMedia = () =>
    send({
      type: "media-times",
      path: contentOrigin.value ? mediaPath.value : null,
      times: readMediaSpots(mediaScope.value),
    })
  let selectionScope = 0
  const appSelectionPath = () => (isApp.value && contentOrigin.value ? location.value : null)
  const syncSelectionScope = () => send({ type: "selection-scope", scope: ++selectionScope })
  const draftPlace = (rect: { left: number; top: number; right: number; bottom: number }, box: FrameBox) => {
    const shown = frame.value?.getBoundingClientRect()
    return {
      left: box.left + rect.left * box.scale,
      top: box.top + rect.top * box.scale,
      width: rect.right - rect.left,
      scale: box.scale,
      clip: { top: shown?.top ?? 0, bottom: shown?.bottom ?? 0 },
    }
  }
  const revealed = ref<number>()
  const authoredVisible = computed(
    () =>
      (isApp.value || drop.value.kind === "html") &&
      !isPrototype.value &&
      docFrames.shown.value !== undefined &&
      (!contentOrigin.value || revealed.value === docFrames.shown.value),
  )
  const frameOrigin = computed(() => drop.value.serverOrigin ?? contentOrigin.value)
  const { ready, send } = useDropFrame(frame, frameOrigin, docFrames.spareElements, (message, box) => {
    switch (message.type) {
      case "document-visible":
        revealed.value = docFrames.shown.value
        if (authoredVisible.value) docFrames.documentVisible()
        return
      case "download-png":
        return void offerPng(message)
      case "comark-quiz:ready":
      case "comark-quiz:answer":
        if (drop.value.kind === "markdown") quiz.receive(message)
        return
      case "runtime-error":
        if (drop.value.kind === "html" && !attached.ready.value && built?.content) return
        if (!isApp.value && drop.value.kind !== "html" && message.kind !== "load" && message.message)
          reportClientError(`frame-${message.kind}`, message.message, {
            drop: drop.value.id,
            ...(message.source ? { source: message.source } : {}),
          })
        if ((isApp.value || drop.value.kind === "html") && !trashed.value && message.message) {
          const { id, version } = drop.value
          if (runtimeReports && (runtimeReports.id !== id || runtimeReports.version !== version))
            void sendRuntimeReports()
          runtimeReports ??= { id, version, errors: [] }
          runtimeReports.errors.push({
            kind: message.kind,
            message: message.message.slice(0, 500),
            source: message.source?.slice(0, 300),
            ...(isApp.value ? { page: page.value } : {}),
          })
          void flushRuntimeReports()
        }
        return
      case "host":
        if (serverApp.value) return
        followFrame(message.path)
        if (isApp.value && unread(page.value))
          return send({ type: "read", page: page.value, grant: drop.value.contentGrant })
        return sendDocument(drop.value.contentGrant)
      case "page": {
        if (!isApp.value || serverApp.value || !unread(message.page)) return
        readPages.value = new Map(readPages.value).set(message.page, message.html ?? null)
        const ids = reading.get(message.page)
        reading.delete(message.page)
        if (ids) void answerFrames(message.page, ids)
        if (message.page !== page.value) return
        return sendDocument()
      }
      case "frame-request": {
        if (!isApp.value || serverApp.value) return
        const target = appPageFor(pages.value, message.path)
        if (!unread(target)) return void answerFrames(target, [message.id])
        reading.set(target, [...(reading.get(target) ?? []), message.id])
        return send({ type: "read", page: target })
      }
      case "location": {
        const before = mediaPath.value
        followFrame(message.path)
        frameDocument = srcdoc.value
        if (ready.value && before !== mediaPath.value) restoreMedia()
        return
      }
      case "navigate":
        if (isApp.value) page.value = message.path
        return
      case "copy":
        return void copy(message.text)
      case "heading":
        if (drop.value.kind === "markdown") options.heading?.(message.id, message.copy === true)
        return
      case "tour":
        if (drop.value.kind === "markdown") options.tour?.(message.href)
        return
      case "question":
      case "question-input":
        if (drop.value.kind === "markdown") options.question?.(message)
        return
      case "questions":
        if (drop.value.kind === "markdown") options.questions?.(message.placed, message.shown)
        return
      case "edit-layout":
        if (drop.value.kind === "markdown") options.editLayout?.(message)
        return
      case "edit-at": {
        if (drop.value.kind !== "markdown" || !options.editable?.value) return
        const source = frame.value
        const { id, version } = drop.value
        const current = () => frame.value === source && drop.value.id === id && drop.value.version === version
        const readPoint = async () => {
          const key = docFrames.shown.value
          if (!current() || key === undefined) return
          const reply = await docFrames.ask(key, { type: "edit-point", id: message.id }, "edit-point", 3000)
          if (current() && reply?.type === "edit-point" && reply.id === message.id) return reply.point
        }
        options.editAt?.(readPoint, (text, caret, key) => {
          if (!current()) return
          send({ type: "edit-preview", id: message.id, text, caret, key })
        })
        return
      }
      case "draft-prompt":
        if (drop.value.kind === "markdown") options.draftPrompt?.(message.id)
        return
      case "draft-open":
        if (drop.value.kind !== "markdown" || !options.draftOpen) return send({ type: "draft-close" })
        return options.draftOpen({ write: message.write, source: message.source, place: draftPlace(message.rect, box) })
      case "draft-rect":
        if (drop.value.kind === "markdown") options.draftMove?.(draftPlace(message.rect, box))
        return
      case "draft-act":
        if (drop.value.kind === "markdown") options.draftAct?.(message.act, message.id)
        return
      case "doc-action":
        if (drop.value.kind === "markdown") options.docAction?.(message.action)
        return
      case "doc-open":
        if (drop.value.kind === "markdown") options.openDrop?.(message.id)
        return
      case "doc-intent":
        if (drop.value.kind === "markdown") options.docIntent?.("markdown")
        return
      case "doc-folder":
        if (drop.value.kind === "markdown") options.docIntent?.("folder")
        return
      case "doc-copied":
        if (drop.value.kind === "markdown") options.docCopied?.(message.ok, message.error)
        return
      case "pointer":
        return options.presence?.point(message.at)
      case "selected":
        if (ready.value && message.scope === selectionScope && (!isApp.value || message.path === appSelectionPath()))
          options.presence?.select(message.at)
        return
      case "activity":
        return options.presence?.activity()
      case "media-time":
        return saveMediaSpot(mediaScope.value, message.index, message.source, message.at, message.duration)
      case "files": {
        const shown = frame.value
        const { id } = drop.value
        for (const path of message.paths)
          void attached
            .load(path)
            .then((data) => frame.value === shown && drop.value.id === id && send({ type: "file-data", path, data }))
        return
      }
      case "embeds":
        return embeds.answer(message.links, send)
      case "embed-page":
        return embeds.page(message.link, message.page, send)
      case "unplaced":
        unplaced.value = new Set(message.ids)
        return
      case "morphed":
        if (message.fallback) kept.value = null
        else if (!isDraft()) draftFrame.value = false
        return
      case "tool":
        frameTool.value = message.tool
        return
      case "ready":
        syncEditability()
        syncSelectionScope()
        if (!isDraft()) draftFrame.value = false
        kept.value = null
        embeds.reloaded()
        variants.value = null
        frameTool.value = "browse"
        restoreMedia()
        if (options.variantBar) send({ type: "picker", do: "sync" })
        return
      case "variants":
        if (options.variantBar && ready.value) variants.value = { ...message }
        return
      case "touch":
        return options.touch?.(message, box)
      case "menu":
        return options.menuAt?.(box.left + message.x * box.scale, box.top + message.y * box.scale, {
          x: message.x,
          y: message.y,
        })
      case "pull":
        return options.pulled?.(message, box)
      case "viewer-shortcut":
        if (
          import.meta.client &&
          viewerKeysAllowed() &&
          options.viewerShortcuts &&
          document.activeElement === frame.value
        )
          options.viewerShortcut?.(message.key)
        return
      case "key":
        if (message.key === "meta_k") return options.palette?.()
        if (options.skipLegacyShortcut?.(message.key, message.tool)) return
        if (message.key === "z")
          return isApp.value && (message.tool ?? "browse") === "browse" ? undefined : options.toggleZen?.()
        if (message.key === "Escape" && options.escape?.()) return
        if (message.key === "ArrowLeft" || message.key === "ArrowRight") return options.arrow?.(message.key)
        if (options.shortcut?.(message.key, message.tool)) return
        return annotations.receive(message, box)
      case "image": {
        let next = message
        if (drop.value.kind === "image") {
          next = {
            ...message,
            ...(message.src.startsWith("blob:") && drop.value.url ? { src: drop.value.url } : {}),
            imageKey: undefined,
          }
        } else if (message.src.startsWith("blob:")) {
          const resolved = message.embed ? embeds.imageUrl?.(message.embed) : undefined
          if (resolved) next = { ...message, src: resolved }
        }
        return annotations.receive(next, box)
      }
      case "area":
        return annotations.receive(drop.value.kind === "image" ? { ...message, imageKey: undefined } : message, box)
      case "selection":
      case "area-shot":
      case "marker":
      case "marks":
      case "mark-retry":
      case "moves":
      case "move-over":
      case "drawing":
      case "draft-place":
      case "page-click":
        annotations.receive(message, box)
    }
  })
  watch([frame, frameKey, () => drop.value.id, () => drop.value.version, appSelectionPath, page], syncSelectionScope, {
    flush: "post",
  })
  watch(frame, () => annotations.clearSelection())
  onMounted(() => contentOrigin.value && send({ type: "hello" }))
  let shown: { id: string; content: string; body: string } | null = null
  watch(
    [content, docBody],
    ([next, body]) => {
      const before = shown
      const { id } = drop.value
      shown = { id, content: next, body }
      const morph =
        before?.id === id &&
        ready.value &&
        !contentOrigin.value &&
        !!body &&
        !!before.body &&
        body !== before.body &&
        next === before.content.replace(before.body, () => body)
      kept.value = morph ? { id, content: next } : null
      if (!morph) return
      built = null
      send({ type: "morph", before: before.body, html: body })
    },
    { flush: "sync", immediate: true },
  )
  watch(
    [srcdoc, () => isApp.value && location.value, contentOrigin, () => drop.value.id],
    ([value, at, origin, id], [before, , oldOrigin, oldId]) => {
      if (serverApp.value) {
        if (at === false || at === frameLocation) return
        if (!at.includes("#") || at.replace(/#.*$/s, "") !== frameLocation.replace(/#.*$/s, "")) ready.value = false
        frameLocation = at
        send({ type: "open", path: at })
        return
      }
      if (id === oldId && origin === oldOrigin) {
        if (!origin && (!before || value === before)) return
        if (origin && asked && !frameDocument && value && drop.value.kind === "html") return sendDocument()
        if (
          origin &&
          (asked ? value === frameDocument && (at === false || at === frameLocation) : frameSrc.value === hostUrl())
        )
          return
      }
      ready.value = false
      variants.value = null
      if (origin || oldOrigin) reloadFrame()
    },
  )
  function activityFor(n: number) {
    const person = options.presence?.threads.value.get(n)
    if (!person) return
    return { ...person, image: frameAvatar(person.image) }
  }
  watchEffect(() => {
    if (ready.value)
      send({
        type: "markers",
        markers: options.pinned.value.map(
          ({
            id,
            n,
            kind,
            areaLayout,
            imageKey,
            selector,
            ox,
            oy,
            ow,
            oh,
            quote,
            quoteContext,
            suggestion,
            ink,
            label,
            resolved,
            version,
            authorId,
            authorName,
            authorImage,
            agent,
            body,
            replies,
            delivery,
          }) => ({
            id,
            n,
            kind,
            areaLayout,
            imageKey: drop.value.kind === "image" ? undefined : imageKey,
            selector,
            ox,
            oy,
            ow,
            oh,
            quote,
            quoteContext,
            suggestion,
            ink,
            label,
            resolved,
            earlier: version < drop.value.version,
            author: writtenBy({ authorName, agent }),
            image: agent ? frameAvatar(agent.image) : authorImage,
            body,
            replies: replies.length,
            ...answeredBy({ authorId, agent, replies }),
            activity: activityFor(n),
            unread: replies.some((reply) => options.unreadMessages?.value.has(reply.id)),
            ...(delivery ? { waiting: delivery.status } : {}),
          }),
        ),
      })
  })
  const floatingThread = computed(() =>
    annotations.popover.value?.type === "thread" ? annotations.popover.value.id : null,
  )
  const openThread = options.activeThread ?? floatingThread
  watch(
    [ready, openThread, floatingThread, () => options.threadOverCard?.value],
    () =>
      ready.value &&
      send({
        type: "active",
        id: openThread.value,
        floating: Boolean(floatingThread.value),
        covered: options.threadOverCard?.value ?? false,
      }),
  )
  watch(
    [frame, () => ready.value && viewerKeysAllowed() && options.viewerShortcuts?.()],
    ([, shortcuts]) => shortcuts && send({ type: "viewer-shortcuts", ...shortcuts }),
  )
  let moveTool: { code: string; css: string } | undefined
  const loadMove = retryingLoad(
    async () => {
      const { createMoveTool, MOVE_CSS } = await import("movemode")
      moveTool = { code: createMoveTool.toString(), css: MOVE_CSS }
    },
    { ready: () => {}, failed: (error) => reportClientError("move-tool", error, { drop: drop.value.id }) },
  )
  watch([ready, annotations.frameTool, () => options.clickComments?.value], async () => {
    const tool = annotations.frameTool.value
    if (tool === "move" && !moveTool) {
      if (ready.value) send({ type: "tool", tool })
      if (!(await loadMove())) return void (annotations.frameTool.value === tool && annotations.setTool("browse"))
    }
    if (!ready.value || annotations.frameTool.value !== tool) return
    send({
      type: "tool",
      tool,
      pointComments: drop.value.kind === "image",
      clickComments: options.clickComments?.value ?? false,
      pen: annotations.penStyle.value,
      ...(tool === "move" && { move: moveTool }),
    })
  })
  watch(
    annotations.penStyle,
    (pen, before) =>
      ready.value &&
      send({
        type: "pen",
        tool: pen.tool,
        ...(pen.color !== before.color ? { color: pen.color } : {}),
        ...(pen.width !== before.width ? { width: pen.width } : {}),
      }),
  )
  if (options.presence) {
    const { cursors, sharing } = options.presence
    watch(
      [ready, cursors, sharing],
      () =>
        ready.value &&
        send({ type: "cursors", cursors: cursors.value.map((cursor) => ({ ...cursor })), share: sharing.value }),
    )
  }
  watch(
    [ready, () => ({ ...annotations.overlays }), () => options.comments?.value],
    () => ready.value && send({ type: "view", ...annotations.overlays, ...options.comments?.value }),
  )
  watch([imageBlob, ready], ([blob, loaded]) => {
    if (!imagePage || imagePage.id !== drop.value.id) return
    if (!loaded) {
      imagePage.shown = undefined
      return
    }
    if (!blob || imagePage.shown === blob) return
    imagePage.shown = blob
    send({ type: "swap-image", data: blob })
  })
  watch(annotations.draftingArea, (now, before) => before && !now && send({ type: "clear-area" }))
  watch(ready, (loaded) => !loaded && annotations.forgetMoves(), { flush: "sync" })
  annotations.onCancelShot((shot) => ready.value && send({ type: "cancel-shot", shot }))
  watch(
    () => ready.value && (options.swipe?.value ?? false),
    (on) => ready.value && send({ type: "swipe", on }),
  )
  watch(
    () => ready.value && (options.menu?.value ?? false),
    (on) => ready.value && send({ type: "menu", on }),
  )
  watch(
    () => (ready.value ? (options.pull?.value ?? 0) : 0),
    (zone) => ready.value && send({ type: "pull", zone }),
  )
  watch(
    [ready, options.inset, options.bottom],
    () => ready.value && send({ type: "inset", right: options.inset.value, bottom: options.bottom.value }),
  )
  watch([ready, options.width], () => ready.value && send({ type: "width", column: DOC_WIDTHS[options.width.value] }))
  function syncEditability() {
    if (ready.value && drop.value.kind === "markdown") send({ type: "editable", on: options.editable?.value ?? false })
  }
  watch([() => options.editable?.value, () => drop.value.version], syncEditability)
  watch(
    [ready, () => options.draftMode?.value ?? false, () => drop.value.version],
    ([loaded, on]) => loaded && drop.value.kind === "markdown" && send({ type: "draft-mode", on }),
  )
  watch(
    [
      ready,
      () => options.draftTools?.value ?? false,
      () => options.draftComments?.value ?? false,
      () => drop.value.version,
    ],
    ([loaded, on, comments]) => loaded && drop.value.kind === "markdown" && send({ type: "draft-tools", on, comments }),
  )
  watch(
    [ready, () => options.zen?.value ?? false],
    ([loaded, zen]) => loaded && drop.value.kind === "markdown" && send({ type: "zen", on: zen }),
  )
  useEventListener("keydown", (event: KeyboardEvent) => {
    const scroll = ready.value && frameScrollKey(event)
    if (scroll) send({ type: "scroll-key", ...scroll })
  })

  const frameScheme = computed(() => (dark.value && ready.value ? "dark" : "light"))
  const pageScheme = computed(() => (dark.value ? "dark" : "light"))

  return {
    srcdoc,
    docFrames,
    contentOrigin,
    frameSrc,
    frameKey,
    frameScheme,
    pageScheme,
    isPrototype,
    imageFailed,
    authoredVisible,
    ready,
    send,
    unplaced,
    openPath,
    variants,
    picker,
    whenHeld,
    quiz,
  }
}
