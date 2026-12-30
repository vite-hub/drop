import { escapeUTF8 as escapeHtml } from "entities"
import type { Files } from "./assets"
import type { Scene } from "./scenes"
import { pageOf, type Screen } from "./screen"

export interface SavedScreen extends Screen {
  styles: number[]
}

export function snapshotHtml(screens: SavedScreen[], files: Files, redirects: Record<string, string> = {}) {
  const urls = [...new Set(screens.flatMap(({ assets }) => assets))].filter((url) => url in files)
  const numbers = new Map(urls.map((url, index) => [encodeURIComponent(url), index]))
  const short = (text: string) =>
    text
      .replace(/@import\s+url\("drop-asset:[^;]*;/g, "")
      .replace(/drop-asset:([\w.~!*'()%-]+)/g, (_, url: string) => `drop-asset:${numbers.get(url) ?? ""}`)
  const data = JSON.stringify(urls.map((url) => files[url])).replaceAll("<", "\\u003c")
  const sheets = screens
    .flatMap((screen) => screen.css)
    .map((sheet) => `<style>${short(sheet).replace(/<(?=\/style)/gi, "\\3c ")}</style>`)
  const paths = new Map<string, number>()
  screens.forEach(({ url }, index) => {
    const page = pageOf(url)
    if (!paths.has(page)) paths.set(page, index)
  })
  const templates = screens.map(({ url: page, title, html, links, root, body, styles }, current) => {
    const targets = links.map((link) => {
      const [address, ...parts] = link.split("#")
      let id = parts.join("#")
      try {
        id = decodeURIComponent(id)
      } catch {
        id = parts.join("#")
      }
      const known = id && html.includes(`id="${escapeHtml(id)}"`)
      if (known && address === page.split("#")[0]) return `${current}#${encodeURIComponent(id)}`
      const exact = screens.findIndex((screen) => screen.url === link)
      const target = pageOf(link)
      return exact >= 0 ? exact : (paths.get(target) ?? paths.get(redirects[target] ?? "") ?? "")
    })
    const attributes = {
      title,
      targets: targets.join(" "),
      styles: styles.join(" "),
      root: short(JSON.stringify(root)),
      body: short(JSON.stringify(body)),
    }
    const list = Object.entries(attributes).map(([name, value]) => ` data-${name}="${escapeHtml(value)}"`)
    return `<template${list.join("")}>${short(html)}</template>`
  })
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(screens[0]!.title)}</title>
<!-- This page has its own --background: Drop leaves its theme out. -->
<template data-sheets>${sheets.join("\n")}</template>
${templates.join("\n")}
<script type="application/json" data-assets>${data}</script>
</head><body><script>(${showScreens.toString()})()</script></body></html>`
}

function showScreens() {
  const root = document.documentElement
  const { body } = document
  document.currentScript!.remove()
  Object.assign(self, { __dropPickerOn: true })
  // SAFETY: snapshotHtml wrote this list and the attributes that dress() reads into the same file.
  // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization
  const assets = JSON.parse(document.querySelector("script[data-assets]")!.textContent) as string[]
  const sheets = document.querySelector<HTMLTemplateElement>("template[data-sheets]")!.content.children
  const screens = document.querySelectorAll<HTMLTemplateElement>("template[data-targets]")
  const styles = new Map<string, HTMLStyleElement>()
  let worn = ""
  let shown: ChildNode[] = []
  let elements: HTMLElement[] = []

  const host = document.createElement("drop-screens")
  host.popover = "manual"
  const shadow = host.attachShadow({ mode: "open" })
  shadow.innerHTML = `<style>
:host{all:initial!important;position:fixed!important;inset:auto 12px 12px auto!important;z-index:2147483647!important;color-scheme:light dark!important}
:host::backdrop{display:none!important}
select{max-width:min(18rem,90vw);padding:6px 10px;border:1px solid GrayText;border-radius:6px;font:14px system-ui;background:Canvas;color:CanvasText}
</style><select data-screen-picker aria-label="Captured screens"></select>`
  const picker = shadow.querySelector("select")!
  screens.forEach((screen, index) => picker.add(new Option(`${index + 1}. ${screen.dataset.title}`)))
  picker.addEventListener("change", () => show(picker.selectedIndex))

  const fill = (text: string) =>
    text.replace(/drop-asset:(\d*)/g, (_, index: string) => assets[Number(index || -1)] || "data:,")

  const within = (node: ParentNode): HTMLElement[] =>
    [...node.querySelectorAll<HTMLElement>("*")].flatMap((el) =>
      el.shadowRoot ? [el, ...within(el.shadowRoot)] : [el],
    )

  function dress(el: HTMLElement, attributes: string) {
    const classes = [...el.classList].filter((name) => name.startsWith("drop-"))
    const variables = [...el.style].filter((name) => name.startsWith("--drop-"))
    const values = variables.map((name) => el.style.getPropertyValue(name))
    for (const name of el.getAttributeNames()) if (!name.startsWith("data-drop-")) el.removeAttribute(name)
    // SAFETY: see `assets`.
    // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization
    const kept = JSON.parse(attributes) as Record<string, string>
    for (const [name, value] of Object.entries(kept)) el.setAttribute(name, fill(value))
    el.classList.add(...classes)
    variables.forEach((name, index) => el.style.setProperty(name, values[index]!))
  }

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- showScreens is written into the copy as text
  function draw(canvas: HTMLCanvasElement, source: string) {
    const image = new Image()
    const { draw: wanted } = canvas.dataset
    image.addEventListener("load", () => {
      if (canvas.dataset.draw !== wanted) return
      const context = canvas.getContext("2d")!
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
    })
    image.src = source
  }

  function prepare(el: HTMLElement, targets: string[]) {
    for (const name of el.getAttributeNames()) {
      const text = el.getAttribute(name)!
      if (!text.includes("drop-asset:")) continue
      const value = fill(text)
      if (value.startsWith("data:,")) el.removeAttribute(name)
      else el.setAttribute(name, value)
    }
    const { localName, dataset } = el
    if (localName === "style") el.textContent = fill(el.textContent)
    if (dataset.indeterminate !== undefined && el instanceof HTMLInputElement) el.indeterminate = true
    if (dataset.draw && el instanceof HTMLCanvasElement) draw(el, dataset.draw)
    if (el.matches("a, area")) el.addEventListener("click", (event) => event.preventDefault())
    const target = targets[Number(dataset.link ?? -1)]
    if (!target) return
    const open = () => {
      const [index, id] = target.split("#")
      if (id && Number(index) === picker.selectedIndex)
        document.getElementById(decodeURIComponent(id))?.scrollIntoView()
      else show(Number(index))
    }
    el.removeAttribute("inert")
    el.addEventListener("click", open)
    if (el.matches("a[href]")) return
    el.setAttribute("role", "link")
    el.tabIndex = 0
    el.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return
      event.preventDefault()
      open()
    })
  }

  function scroll() {
    for (const el of [root, body, ...elements]) {
      const [left, top] = (el.dataset.scroll ?? "").split(",").map(Number)
      if (top !== undefined) el.scrollTo({ left, top, behavior: "instant" })
    }
  }

  let scenes: { el: HTMLElement; anchor: HTMLElement; steps: Scene["steps"]; frames: string[]; at: number }[] = []

  function readScenes() {
    scenes = [root, body, ...elements].flatMap((el) => {
      if (!el.dataset.scenes) return []
      // SAFETY: see `assets`.
      // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization
      const { depth, steps } = JSON.parse(el.dataset.scenes) as Scene
      let anchor = el.parentElement ?? root
      for (let up = depth; up > 0; up--) anchor = anchor.parentElement ?? root
      // SAFETY: see `assets`.
      // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization
      const frames = JSON.parse(el.dataset.frames ?? "[]") as string[]
      return [{ el, anchor, steps, frames, at: -1 }]
    })
  }

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- showScreens is written into the copy as text
  const words = (text?: string | null) => (text ?? "").split(/\s+/).filter(Boolean)

  function playScenes() {
    for (const scene of scenes) {
      const { el, anchor, steps, frames } = scene
      const top = anchor.getBoundingClientRect().top / innerHeight
      const at = Math.max(
        0,
        steps.findLastIndex((step) => step.top >= top),
      )
      if (at === scene.at) continue
      scene.at = at
      for (const [name, value] of Object.entries(steps[at]!.attributes))
        if (name === "class") {
          el.classList.remove(...steps.flatMap(({ attributes }) => words(attributes.class)))
          el.classList.add(...words(value))
        } else if (value === null) el.removeAttribute(name)
        else el.setAttribute(name, value)
      const frame = frames[Number(steps[at]!.attributes["data-draw"] ?? -1)]
      if (frame && el instanceof HTMLCanvasElement) draw(el, frame)
    }
  }
  addEventListener("scroll", playScenes, { passive: true })
  addEventListener("resize", playScenes)

  function placePicker() {
    if (screens.length === 1) return
    const modal = elements.findLast((el) => el.matches("dialog:modal"))
    ;(modal ?? root).append(host)
    host.showPopover()
  }

  function show(index: number) {
    const screen = screens[index]!
    const { targets, styles: list, root: rootAttributes, body: bodyAttributes } = screen.dataset
    // SAFETY: cloning a fragment gives a fragment.
    const view = screen.content.cloneNode(true) as DocumentFragment
    elements = within(view)
    for (const el of elements) prepare(el, targets!.split(" "))
    if (list !== worn) {
      for (const style of styles.values()) style.remove()
      for (const id of list!.split(" ").filter(Boolean)) {
        let style = styles.get(id)
        if (!style) {
          style = document.createElement("style")
          style.textContent = fill(sheets[Number(id)]!.textContent)
          styles.set(id, style)
        }
        document.head.append(style)
      }
      worn = list!
    }
    dress(root, rootAttributes!)
    dress(body, bodyAttributes!)
    for (const node of shown) node.remove()
    shown = [...view.childNodes]
    body.prepend(view)
    for (const el of elements) {
      if (el.dataset.modal !== undefined && el instanceof HTMLDialogElement) {
        el.removeAttribute("open")
        el.showModal()
        el.addEventListener("close", placePicker)
      }
      if (el.dataset.popoverOpen !== undefined) el.showPopover()
    }
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    picker.selectedIndex = index
    placePicker()
    root.scrollTo({ left: 0, top: 0, behavior: "instant" })
    scroll()
    readScenes()
    playScenes()
    requestAnimationFrame(scroll)
    const current = elements
    const images = current.filter((el) => el instanceof HTMLImageElement)
    void Promise.allSettled(images.map((image) => image.decode())).finally(() => {
      if (elements === current) scroll()
    })
  }
  show(0)
}
