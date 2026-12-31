import {
  deferImages,
  deferMedia,
  deferPdfs,
  embeddedImagePaths,
  embeddedMediaPaths,
  embeddedPdfPaths,
  FILE_LINK,
  localPdf,
} from "#shared/embedded-images"
import type { DropDetail } from "#shared/types"

const cached = <T>(read: (path: string) => Promise<T>) => {
  const fetched = new Map<string, Promise<T | null>>()
  const get = (path: string) => {
    let file = fetched.get(path)
    if (!file) {
      file = read(path).catch((error: unknown) => {
        reportClientError("attachment", error)
        if (fetched.get(path) === file) fetched.delete(path)
        return null
      })
      fetched.set(path, file)
    }
    return file
  }
  return Object.assign(get, { clear: () => fetched.clear() })
}
const readBlob = (path: string) => $fetch<Blob>(path, { responseType: "blob" })
type Sources = Pick<DropDetail, "content" | "html" | "attachments">
export const imagePaths = (drop: Sources, host: string) =>
  embeddedImagePaths(
    drop,
    host,
    (drop.attachments ?? []).filter((file) => file.kind === "image").map((file) => new URL(file.url).pathname),
  )
const mediaPaths = (drop: Sources, host: string) =>
  embeddedMediaPaths(
    drop,
    host,
    (drop.attachments ?? []).map((file) => new URL(file.url).pathname),
  )

export function deferAttachments(drop: Sources, { host, origin }: { host: string; origin: string }) {
  let html = drop.html ?? ""
  if (/<img/i.test(html)) html = deferImages(html, imagePaths(drop, host))
  if (/<(?:video|audio)/i.test(html)) html = deferMedia(html, mediaPaths(drop, host))
  return deferPdfs(html, origin)
}

export function useAttachmentData(drop: Ref<DropDetail>) {
  const data = shallowRef<Record<string, string> | null>(null)
  const { host, origin } = useRequestURL()
  const images = computed(() => imagePaths(drop.value, host))
  const media = computed(() => mediaPaths(drop.value, host))
  const pdfs = computed(() => embeddedPdfPaths(drop.value.html ?? "", origin))
  const readImage = (path: string) => readKept(keys.image(path), () => readBlob(path))
  const fetchImage = cached(readImage)
  const inlineImage = cached((path) => readImage(path).then(blobDataUrl))
  const fetchMedia = cached(readBlob)
  const clearCaches = () => {
    fetchImage.clear()
    inlineImage.clear()
    fetchMedia.clear()
  }
  watch(() => drop.value.id, clearCaches, { flush: "sync" })
  onScopeDispose(clearCaches)
  const deferred = computed(() => drop.value.kind === "markdown")
  watch(
    () => (deferred.value ? null : images.value),
    async (paths, _, onCleanup) => {
      if (!paths?.length) {
        data.value = {}
        return
      }
      data.value = null
      if (import.meta.server) return
      let stale = false
      onCleanup(() => (stale = true))
      const entries = await Promise.all(
        paths.map(async (path) => {
          const url = await inlineImage(path)
          return url ? ([path, url] as const) : null
        }),
      )
      if (!stale) data.value = Object.fromEntries(entries.filter((entry) => entry !== null))
    },
    { immediate: true, flush: "sync" },
  )
  const inline = (source: string) =>
    data.value ? source.replace(FILE_LINK, (match, path: string) => data.value![path] ?? match) : source
  const load = (path: string): Promise<string | Blob | null> =>
    images.value.includes(path)
      ? (deferred.value ? fetchImage : inlineImage)(path)
      : media.value.includes(path) || pdfs.value.includes(path)
        ? fetchMedia(path)
        : Promise.resolve(null)
  const pdfOf = (src: string) => localPdf(src, origin)
  return { ready: computed(() => data.value !== null), deferred, inline, load, pdfs, pdfOf }
}
