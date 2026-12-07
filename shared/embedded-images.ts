export const FILE_LINK = /(?:https?:\/\/[^\s"'()<>]+)?(\/f\/[0-9a-f-]{36}\.[a-z0-9]{1,16})(?:\?raw)?/gi

export const absoluteFileLinks = (source: string, origin: string) =>
  source.replace(FILE_LINK, (_, path: string) => new URL(path, origin).href)

const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i
const MEDIA_FILE = /\.(?:mp4|webm|mov|m4v|mp3|wav|ogg|m4a)$/i
const PDF_FILE = /\.pdf$/i
const MAX_IMAGES = 60
export const MAX_PDFS = 10

const ONE_FILE_LINK = new RegExp(`^${FILE_LINK.source}$`, "i")
const IMAGE_TAG = /<img(?=[\s/>])[^>]*>/gi
const MEDIA_TAG = /<(?:video|audio)(?=[\s/>])[^>]*>/gi
const SRC = /\ssrc\s*=\s*(["'])(.*?)\1/i
const SRCSET = /\ssrcset\s*=\s*(["'])(.*?)\1/i
type Sources = { content?: string | null; html?: string | null }

function embeddedPaths(file: RegExp, tags: RegExp, sources: Sources, host: string, attachments: string[]): string[] {
  const html = sources.html ?? ""
  const paths = new Set<string>()
  const localPath = ([link, path]: RegExpMatchArray) => {
    if (path && file.test(path) && (link.startsWith("/") || URL.parse(link)?.host === host)) return path
  }
  for (const [tag] of html.matchAll(tags)) {
    const src = tag.match(SRC)?.[2]?.match(ONE_FILE_LINK)
    const path = src && localPath(src)
    if (path) {
      paths.add(path)
    } else if (tags === IMAGE_TAG) {
      for (const candidate of (tag.match(SRCSET)?.[2] ?? "").matchAll(FILE_LINK)) {
        const fallback = localPath(candidate)
        if (!fallback) continue
        paths.add(fallback)
        break
      }
    }
    if (paths.size === MAX_IMAGES) return [...paths]
  }
  for (const path of attachments) {
    paths.add(path)
    if (paths.size === MAX_IMAGES) return [...paths]
  }
  for (const link of `${sources.content ?? ""}\n${html}`.matchAll(FILE_LINK)) {
    const path = localPath(link)
    if (path) paths.add(path)
    if (paths.size === MAX_IMAGES) break
  }
  return [...paths]
}

export const embeddedImagePaths = (sources: Sources, host: string, attachments: string[] = []) =>
  embeddedPaths(IMAGE_FILE, IMAGE_TAG, sources, host, attachments)

export const embeddedMediaPaths = (sources: Sources, host: string, attachments: string[] = []) =>
  embeddedPaths(
    MEDIA_FILE,
    MEDIA_TAG,
    sources,
    host,
    attachments.filter((path) => MEDIA_FILE.test(path)),
  )

function pdfAttachment(src: string) {
  const suffix = src.replace(/^https?:\/\/[^/\\?#\s"'()<>]+/i, "")
  if (!suffix.startsWith("/")) return
  const path = suffix.match(ONE_FILE_LINK)?.[1]
  if (!path || !PDF_FILE.test(path)) return
  if (suffix === src) return { path }
  const url = URL.parse(src)
  if (url?.pathname === path && !url.username && !url.password) return { path, origin: url.origin }
}

export function pdfFile(src: string) {
  return pdfAttachment(src)?.path
}

export function localPdf(src: string, origin: string) {
  const file = pdfAttachment(src)
  if (file && (!file.origin || file.origin === origin)) return file.path
}

const PDF_BOX = /<figure class="drop-embed" data-drop-src="([^"]*)" data-kind="pdf"/g

export const embeddedPdfPaths = (html: string, origin: string) =>
  [...new Set(Array.from(html.matchAll(PDF_BOX), ([, src = ""]) => localPdf(src, origin)))]
    .filter((path) => path !== undefined)
    .slice(0, MAX_PDFS)

export const deferPdfs = (html: string, origin: string) =>
  html.replace(PDF_BOX, (tag, src: string) => {
    const path = localPdf(src, origin)
    return path ? `${tag} data-drop-file="${path}"` : tag
  })

const PENDING_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

export function deferImages(html: string, paths: string[]) {
  const wanted = new Set(paths)
  return html.replace(IMAGE_TAG, (tag) => {
    const src = tag.match(SRC)?.[2]
    const srcset = tag.match(SRCSET)?.[2]
    const srcPath = src?.match(ONE_FILE_LINK)?.[1]
    const path =
      srcPath && wanted.has(srcPath)
        ? srcPath
        : [...(srcset ?? "").matchAll(FILE_LINK)]
            .map((match) => match[1])
            .find((candidate): candidate is string => !!candidate && wanted.has(candidate))
    if (!path || !wanted.has(path)) return tag

    let deferred = tag.replace(/\s(?:srcset|sizes)\s*=\s*(["']).*?\1/gi, "")
    const own = src && srcPath === path ? src : path
    if (src) {
      deferred = deferred.replace(SRC, ` src="${PENDING_IMAGE}" data-drop-image="${path}" data-drop-src="${own}"`)
    } else {
      deferred = deferred.replace(
        /<img\b/i,
        `<img src="${PENDING_IMAGE}" data-drop-image="${path}" data-drop-src="${own}"`,
      )
    }
    return deferred
  })
}

export function deferMedia(html: string, paths: string[]) {
  const wanted = new Set(paths)
  return html.replace(MEDIA_TAG, (tag) => {
    const path = tag.match(SRC)?.[2]?.match(ONE_FILE_LINK)?.[1]
    if (!path || !wanted.has(path)) return tag
    return tag.replace(SRC, ` data-drop-media="${path}"`)
  })
}
