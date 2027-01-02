import { dropPath } from "#shared/links"
import type { DropDetail, FolderReviewItem } from "#shared/types"
import type { Router } from "vue-router"
import { loadHtmlRuntime } from "../lib/frame-runtime"

const RENEW = 90_000
const OFFLINE_ITEMS = 20
const OFFLINE_RENEW = 5 * 60_000
const visibleFolders = new Set<() => string | undefined>()
const offlinePasses = new Map<string, { started: number; current: () => boolean }>()

function scheduleIdle(run: () => void): () => void {
  if (typeof globalThis.requestIdleCallback === "function") {
    const id = globalThis.requestIdleCallback(run, { timeout: 2_000 })
    return () => globalThis.cancelIdleCallback?.(id)
  }
  run()
  return () => {}
}
function waitIdle(): Promise<void> {
  if (typeof globalThis.requestIdleCallback !== "function") return Promise.resolve()
  return new Promise((resolve) => {
    globalThis.requestIdleCallback(() => resolve(), { timeout: 2_000 })
  })
}

type FolderMove = { id: string; folder: string; path: string }

function createFolderMoves(router: Router) {
  const pending = shallowRef<FolderMove>()
  type Destination = Router["currentRoute"]["value"]
  const destinations = new WeakMap<Destination, FolderMove>()
  const moves: {
    pending: typeof pending
    destinations: typeof destinations
    opening?: { move: FolderMove; token: string; done: ReturnType<Router["push"]> }
  } = { pending, destinations }
  function cancelOtherMoves(path: string) {
    if (path !== moves.opening?.move.path) pending.value = undefined
  }
  router.beforeEach((to) => cancelOtherMoves(to.fullPath))
  router.afterEach((to, _, failure) => {
    if (failure) return
    cancelOtherMoves(to.fullPath)
    const opening = moves.opening
    if (opening?.move.path === to.fullPath && router.options.history.state.dropFolderMove === opening.token)
      destinations.set(to, opening.move)
  })
  return moves
}

const folderMoves = new WeakMap<Router, ReturnType<typeof createFolderMoves>>()

export function currentFolderMove(router: Router) {
  const route = router.currentRoute.value
  return folderMoves.get(router)?.destinations.get(route)
}

type Load = (key: string, load: () => Promise<unknown>) => Promise<unknown>

function warmFile(path: string, load: Load, priority: "low" | "auto") {
  return load(keys.image(path), () => $fetch<Blob>(path, { responseType: "blob", priority }))
}

type DropRef = Pick<FolderReviewItem, "id"> & { link?: string }

export async function readDropDetail(
  id: string,
  version: number | undefined,
  folder: string | undefined,
  priority: "low" | "auto",
  signal?: AbortSignal,
) {
  const detail = await $fetch<DropDetail>(`/api/drops/${id}`, {
    query: { prefetch: 1, in: folder, ...(version && { v: version }) },
    priority,
    ...(signal && { signal }),
  })
  if (detail.kind === "html" && detail.content) void loadHtmlRuntime(detail.content).catch(() => {})
  return detail
}

export function readDropComments(
  id: string,
  version: number | undefined,
  priority: "low" | "auto",
  signal?: AbortSignal,
) {
  return $fetch(`/api/drops/${id}/comments`, {
    ...(version && { query: { v: version } }),
    priority,
    ...(signal && { signal }),
  })
}

function readDrop(
  item: DropRef,
  {
    folder,
    version,
    publicView,
    load,
    priority,
  }: { folder?: string; version?: number; publicView: boolean; load: Load; priority: "low" | "auto" },
) {
  return {
    link:
      publicView && item.link
        ? load(keys.dropLink(item.link), () => $fetch(`/api/links/${item.link}`, { priority }))
        : null,
    // SAFETY: this key holds what this request returned.
    detail: load(prefetchedDropKey(keys.drop(item.id, version), folder), () =>
      readDropDetail(item.id, version, folder, priority),
    ) as Promise<DropDetail | undefined>,
    comments: load(keys.comments(item.id, version), () => readDropComments(item.id, version, priority)),
  }
}

export function warmDrop(
  item: DropRef,
  options: { folder?: string; version?: number; publicView?: boolean; renew?: boolean } = {},
) {
  if (!prefetchedSession()() || saveData()) return
  const { link, detail, comments } = readDrop(item, {
    folder: options.folder,
    version: options.version,
    publicView: options.publicView ?? false,
    load: (key, read) => prefetch(key, read, options.renew),
    priority: "auto",
  })
  void Promise.all([...(link ? [link] : []), detail, comments]).catch(() => {})
}

// SAFETY: TypeScript's DOM types leave out navigator.connection, which Chrome has and Firefox and Safari don't.
const saveData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true

export function useFolderReview(
  drop: Ref<DropDetail>,
  options: {
    publicView: boolean
    available: () => boolean
  },
) {
  const router = useRouter()
  const moves = folderMoves.get(router) ?? createFolderMoves(router)
  folderMoves.set(router, moves)
  const review = computed(() => drop.value.folderReview)
  const items = computed(() => review.value?.items ?? [])
  const near = shallowRef(new Map<string, DropDetail>())
  function keepNear(add?: DropDetail) {
    const at = review.value?.at ?? -1
    const around = new Set(items.value.slice(Math.max(0, at - 2), at + 3).map(({ id }) => id))
    const next = new Map([...near.value].filter(([id]) => around.has(id)))
    if (add && around.has(add.id)) next.set(add.id, add)
    near.value = next
  }
  const nuxtApp = useNuxtApp()
  const shownData = (key: string) => nuxtApp._asyncData[key]?.data.value
  function holdLeft(id: string) {
    const item = items.value.find((entry) => entry.id === id)
    if (!item) return
    const folder = item.linked ? review.value?.folder.id : undefined
    holdPrefetched(prefetchedDropKey(keys.drop(id), folder), shownData(keys.drop(id)))
    holdPrefetched(keys.comments(id), shownData(keys.comments(id)))
    if (options.publicView) holdPrefetched(keys.dropLink(item.link), shownData(keys.dropLink(item.link)))
  }
  let left = drop.value
  watch(
    () => drop.value.id,
    (id) => {
      const move = moves.pending.value
      if (move?.id === id && move.path === router.currentRoute.value.fullPath) moves.pending.value = undefined
      if (left.id !== id) {
        keepNear(left)
        holdLeft(left.id)
      }
      left = drop.value
    },
    { immediate: true },
  )
  const neighbours = computed(() => {
    const at = review.value?.at ?? -1
    return [items.value[at - 1], items.value[at + 1]].flatMap((item) => (item && near.value.get(item.id)) || [])
  })
  const at = computed(() => {
    const move = moves.pending.value
    if (move && move.folder === review.value?.folder.id) {
      const index = items.value.findIndex(({ id }) => id === move.id)
      if (index >= 0) return index
    }
    return review.value?.at ?? -1
  })
  const shown = computed(() => at.value >= 0 && options.available())
  const listOpen = ref(false)
  const to = (item: Pick<FolderReviewItem, "id" | "link" | "slug" | "linked">) =>
    `${options.publicView ? dropPath(item) : `/drops/${item.id}`}${item.linked && review.value ? `?in=${encodeURIComponent(review.value.folder.id)}` : ""}`

  function warm(
    item: FolderReviewItem | undefined,
    folderId: string | undefined,
    { renew = false, queueImages }: { renew?: boolean; queueImages?: (detail: DropDetail) => void } = {},
  ) {
    if (!item) return
    const current = prefetchedSession()
    if (!current()) return
    const folder = item.linked ? folderId : undefined
    const load: Load = queueImages ? readKept : (key, read) => prefetch(key, read, renew)
    const priority = queueImages ? "low" : "auto"
    const { link, detail, comments } = readDrop(item, { folder, publicView: options.publicView, load, priority })
    const requests = [
      ...(link ? [link] : []),
      detail.then((loaded) => {
        if (current()) {
          keepNear(loaded)
          if (loaded) queueImages?.(loaded)
          if (!queueImages && loaded?.kind === "image" && loaded.url)
            void warmFile(loaded.url, load, priority).catch(() => {})
        }
        return loaded
      }),
      comments,
    ]
    return queueImages ? Promise.allSettled(requests) : Promise.all(requests)
  }

  const visibility = useDocumentVisibility()
  let cancelIdle: (() => void) | undefined
  const visibleFolder = () => (visibility.value === "visible" ? review.value?.folder.id : undefined)
  onScopeDispose(() => {
    visibleFolders.delete(visibleFolder)
    cancelIdle?.()
  })

  async function keepFolder() {
    const context = review.value
    if (!shown.value || !context || saveData() || visibility.value !== "visible") return
    const folder = context.folder.id
    const previous = offlinePasses.get(folder)
    if (previous?.current() && Date.now() - previous.started < OFFLINE_RENEW) return
    const pass = { started: Date.now(), current: prefetchedSession() }
    if (!pass.current()) return
    offlinePasses.set(folder, pass)
    function canWarm() {
      if (!pass.current() || offlinePasses.get(folder) !== pass) return false
      if (navigator.onLine && [...visibleFolders].some((read) => read() === folder)) return true
      offlinePasses.delete(folder)
      return false
    }
    let images = Promise.resolve()
    const queued = new Set<string>()
    function queueImages(detail: DropDetail) {
      if (!canWarm()) return
      const paths = imagePaths(detail, location.host)
      if (detail.kind === "image" && detail.url) paths.push(detail.url)
      for (const path of paths) {
        if (queued.has(path)) continue
        queued.add(path)
        images = images.then(async () => {
          if (canWarm()) await warmFile(path, readKept, "low").catch(() => {})
          return undefined
        })
      }
    }
    const nearest = items.value
      .map((item, index) => ({ item, far: Math.abs(index - context.at) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, OFFLINE_ITEMS)
    let first = true
    for (const { item } of nearest) {
      if (!first) await waitIdle()
      first = false
      if (!canWarm()) break
      await warm(item, folder, { queueImages })
    }
    await images
  }

  function scheduleKeepFolder() {
    if (!shown.value || !review.value || saveData() || visibility.value !== "visible") return
    cancelIdle?.()
    cancelIdle = scheduleIdle(() => void keepFolder())
  }

  let lastWarm = -Infinity
  function warmAround(renew: boolean) {
    const context = review.value
    if (!shown.value || !context || moves.pending.value || !navigator.onLine) return
    lastWarm = Date.now()
    void warm(items.value[context.at + 1], context.folder.id, { renew })
    void warm(items.value[context.at - 1], context.folder.id, { renew })
  }
  const mounted = shallowRef(false)
  onMounted(() => {
    mounted.value = true
    visibleFolders.add(visibleFolder)
    warmAround(false)
    scheduleKeepFolder()
  })
  const renewTimer = useIntervalFn(() => {
    if (visibility.value === "visible") warmAround(true)
  }, RENEW)
  watch(
    () => mounted.value && shown.value && visibility.value === "visible",
    (active) => (active ? renewTimer?.resume() : renewTimer?.pause()),
    { immediate: true },
  )
  watch(visibility, (now) => {
    if (now === "visible" && Date.now() - lastWarm >= RENEW / 2) warmAround(true)
  })
  watch([() => drop.value.id, visibility], () => visibility.value === "visible" && scheduleKeepFolder())

  function show(index: number) {
    const item = items.value[index]
    const folder = review.value?.folder.id
    if (!item || !folder || index === at.value || !shown.value) return false
    const ahead = items.value[index + Math.sign(index - at.value)]
    const destination = router.resolve(to(item))
    const move = { id: item.id, folder, path: destination.fullPath }
    moves.pending.value = move
    listOpen.value = false
    const settle = () => {
      if (moves.pending.value === move) moves.pending.value = undefined
    }
    async function open() {
      await warm(item, folder)
      await moves.opening?.done.catch(() => {})
      if (moves.pending.value !== move) return
      if (!options.available()) return settle()
      void warm(ahead, folder)
      const token = crypto.getRandomValues(new Uint32Array(2)).join("-")
      const { path, query, hash } = destination
      const done = router.push({ path, query, hash, state: { dropFolderMove: token } })
      const opening = { move, token, done }
      moves.opening = opening
      try {
        if (await opening.done) settle()
      } finally {
        delete moves.opening
      }
    }
    void open().catch(settle)
    return true
  }
  const step = (by: -1 | 1) => at.value >= 0 && show(at.value + by)

  function press(key: string, marking: boolean) {
    if (!shown.value) return false
    if (key === "j" || key === "k") return step(key === "j" ? 1 : -1)
    if (marking) return false
    if (key === "[") listOpen.value = !listOpen.value
    else return false
    return true
  }

  return {
    review,
    items,
    neighbours,
    at,
    shown,
    listOpen,
    to,
    show,
    step,
    press,
  }
}
