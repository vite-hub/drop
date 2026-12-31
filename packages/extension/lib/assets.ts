import { browser } from "wxt/browser"
import { hasOrigin } from "./permissions"
import type { Screen } from "./screen"

export interface Asset {
  size: number
  passes: number
}

export type Files = Record<string, string>

export interface LoadedScreen extends Screen {
  files: Files
}

type Load = (url: string) => Promise<string | null>

const SHRINK = [
  { edge: 640, quality: 0.7 },
  { edge: 1280, quality: 0.8 },
  { edge: 2560, quality: 0.85 },
]
const RASTER = /^data:image\/(?:png|jpeg|webp|avif|gif|bmp);/
const INLINE = /data:image\/(?:png|jpeg|webp|avif);base64,[\w+/=]{8192,}/g
const IMPORT = /@import\s+url\("drop-asset:([^"]+)"\)([^;]*);/g

export async function fetchAsset(url: string, cookies = true): Promise<string | null> {
  const signal = AbortSignal.timeout(10000)
  let gone = false
  let file: Blob | undefined
  for (const credentials of cookies ? (["same-origin", "include"] as const) : (["omit"] as const)) {
    try {
      const response = await fetch(url, {
        credentials,
        signal,
        cache: credentials === "include" ? "no-cache" : "force-cache",
      })
      gone = response.status === 404 || response.status === 410
      if (!response.ok || response.headers.get("content-type")?.startsWith("text/html")) continue
      file = await response.blob()
      break
    } catch {}
  }
  if (!file && url.startsWith("blob:")) {
    const image = [...document.images].find(({ currentSrc }) => currentSrc === url)
    if (!image?.naturalWidth) return null
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext("2d")!.drawImage(image, 0, 0)
    return canvas.toDataURL()
  }
  if (!file) return gone ? "" : null
  const reader = new FileReader()
  const loaded = new Promise((resolve) => (reader.onloadend = resolve))
  reader.readAsDataURL(new Blob([file], { type: file.type.split(";")[0]! }))
  await loaded
  return typeof reader.result === "string" ? reader.result : null
}

export function assetSource(cookies: boolean, signal?: AbortSignal) {
  const held = new Map<string, Promise<string | null>>()
  const lanes = Array.from({ length: 6 }, (): Promise<unknown> => Promise.resolve())
  let turn = 0
  function queue<T>(task: () => Promise<T>) {
    const lane = turn++ % lanes.length
    const next = lanes[lane]!.then(task)
    lanes[lane] = next.catch(() => undefined)
    return next
  }
  return {
    from(tabId?: number, frameIds?: number[]): Load {
      return (url) => {
        const read = () =>
          queue(async () => {
            signal?.throwIfAborted()
            const [frame] =
              tabId === undefined
                ? []
                : await browser.scripting.executeScript({ target: { tabId, frameIds }, func: fetchAsset, args: [url] })
            if (typeof frame?.result === "string") return frame.result
            return url.startsWith("blob:") || !(await hasOrigin(new URL(url).origin)) ? null : fetchAsset(url, cookies)
          })
        const next = held.get(url)?.catch(read) ?? read()
        held.set(url, next)
        return next
      }
    },
    forget: (urls: string[]) => urls.forEach((url) => held.delete(url)),
  }
}

const token = (url: string) => {
  const [file, id] = url.split("#")
  return `drop-asset:${encodeURIComponent(file!)}${id ? `#${id}` : ""}`
}

export async function fill<T extends Screen>(
  screen: T,
  load: Load,
  known: (url: string) => boolean,
  shown = screen.html,
): Promise<T & LoadedScreen> {
  const files: Files = {}
  const assets = new Set<string>()
  const add = (urls: Iterable<string>) =>
    Promise.all(
      [...urls].map(async (url) => {
        if (assets.has(url)) return
        assets.add(url)
        const data = known(url) ? null : await load(url)
        if (data !== null) files[url] = data
      }),
    )

  let characters: Set<string> | undefined
  async function inline(text: string, ancestors: string[] = []): Promise<string> {
    let result = ""
    let end = 0
    for (const { 0: rule, 1: key, 2: conditions, index } of text.matchAll(IMPORT)) {
      const url = decodeURIComponent(key!)
      const data = files[url]
      result += text.slice(end, index)
      end = index + rule.length
      if (ancestors.includes(url)) continue
      if (data === undefined) {
        result += rule
        continue
      }
      assets.delete(url)
      characters ??= new Set(shown)
      const { css, urls } = localize(await (await fetch(data)).text(), url, characters)
      const chain = [...ancestors, url]
      await add([...urls].filter((asset) => !chain.includes(asset)))
      result += conditional(await inline(css, chain), conditions!)
    }
    return result + text.slice(end)
  }

  await add(screen.assets)
  let html = await inline(screen.html)
  const css: string[] = []
  for (const sheet of screen.css) css.push(await inline(sheet))
  const images = new Map<string, string>()
  for (const [data] of screen.html.matchAll(INLINE)) {
    if (images.has(data)) continue
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data))
    const url = `inline:${new Uint8Array(digest).join("-")}`
    files[url] = data
    assets.add(url)
    images.set(data, token(url))
  }
  if (images.size) html = html.replace(INLINE, (data) => images.get(data) ?? data)
  return { ...screen, html, css, assets: [...assets], files }
}

function localize(sheet: string, base: string, characters: Set<string>) {
  const urls = new Set<string>()
  const local = (value: string) => {
    const url = URL.parse(value.replace(/\\(.)/g, "$1"), base)
    if (!url || !/^https?:$/.test(url.protocol)) return 'url("data:,")'
    urls.add(url.href.split("#")[0]!)
    return `url("${token(url.href)}")`
  }
  const css = sheet
    .replace(/^@charset[^;]*;/i, "")
    .replace(/@font-face\s*\{[^}]*\}/gi, (face) => {
      const range = /unicode-range:([^;}]+)/i.exec(face)?.[1]
      if (range && !covers(range, characters)) return ""
      const [woff2] = /url\([^)]*\)\s*format\(\s*["']?woff2[^)]*\)/i.exec(face) ?? []
      return woff2 && !/url\(\s*["']?data:/i.test(face)
        ? face.replace(/src\s*:[^;}]*;?/gi, "").replace(/\}$/, `;src:${woff2}}`)
        : face
    })
    .replace(
      /\/\*.*?\*\/|@namespace[^;]*;|@import\s+(["'])(.*?)\1|url\(\s*(["']?)(.*?)\3\s*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gis,
      (match: string, _quote, imported?: string, _mark?: string, value?: string) => {
        if (match.startsWith("/*")) return ""
        if (imported !== undefined) return `@import ${local(imported)}`
        return value && !/^(?:data:|#)/i.test(value) ? local(value) : match
      },
    )
    .replace(/<(?=\/style)/gi, "\\3c ")
  return { css, urls }
}

function covers(range: string, characters: Set<string>) {
  const ranges = range.split(",").map((part) => {
    const [from, to = from] = part.trim().slice(2).split("-")
    return [parseInt(from!.replaceAll("?", "0"), 16), parseInt(to!.replaceAll("?", "f"), 16)] as const
  })
  return [...characters].some((character) => {
    const code = character.codePointAt(0)!
    return ranges.some(([from, to]) => code >= from && code <= to)
  })
}

function conditional(css: string, conditions: string) {
  const [, layer, name = "", supports, media] =
    /^\s*(layer\b(?:\(([^)]*)\))?)?\s*(?:supports\(((?:[^()]|\([^()]*\))*)\))?\s*(.*)$/is.exec(conditions)!
  if (layer) css = `@layer ${name}{${css}}`
  if (supports) css = `@supports (${supports}){${css}}`
  return media ? `@media ${media}{${css}}` : css
}

export const storedAsset = (data: string): Asset => ({
  size: data.length,
  passes: data.length > 8192 && RASTER.test(data) ? SHRINK.length : 0,
})

export async function shrink(excess: number, assets: Record<string, Asset>, files: Files, read: Load) {
  for (let pass = SHRINK.length; pass > 0; pass--) {
    const pictures = Object.keys(assets)
      .filter((url) => assets[url]!.passes >= pass)
      .sort((a, b) => assets[b]!.size - assets[a]!.size)
    for (const url of pictures) {
      if (excess <= 0) return excess
      const before = files[url] ?? (await read(url))!
      const after = await reencode(before, SHRINK[pass - 1]!)
      excess -= before.length - after.length
      files[url] = after
      assets[url] = { size: after.length, passes: pass - 1 }
    }
  }
  return excess
}

export async function toDataUrl(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return `data:${file.type};base64,${btoa(binary)}`
}

async function reencode(data: string, { edge, quality }: (typeof SHRINK)[number]) {
  const source = /data:image\/[a-z]+;base64,[\w+/=]+/.exec(data)![0]
  const image = await createImageBitmap(await (await fetch(source)).blob()).catch(() => undefined)
  if (!image) return data
  const [, width = image.width, height = image.height] = /width='(\d+)' height='(\d+)'/.exec(data) ?? []
  const scale = Math.min(1, edge / Math.max(image.width, image.height))
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale)),
  )
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const webp = await toDataUrl(await canvas.convertToBlob({ type: "image/webp", quality }))
  const size = `width='${width}' height='${height}'`
  const next =
    canvas.width === Number(width)
      ? webp
      : `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' ${size}%3E%3Cimage ${size} preserveAspectRatio='none' href='${webp}'/%3E%3C/svg%3E`
  return next.length < data.length ? next : data
}
