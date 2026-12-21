import { escapeUTF8 as escapeHtml } from "entities"
import type { Screen } from "./screen"

export interface SavedScreen extends Screen {
  styles: number[]
}

export function snapshotHtml(screens: SavedScreen[]) {
  const sheets = screens
    .flatMap((screen) => screen.css)
    .map((sheet) => `<style data-sheet>${sheet.replace(/<(?=\/style)/gi, "\\3c ")}</style>`)
  const options = screens.map(({ title }, index) => `<option>${index + 1}. ${escapeHtml(title)}</option>`)
  const paths = new Map<string, number>()
  screens.forEach(({ url }, index) => {
    const { pathname } = new URL(url)
    if (!paths.has(pathname)) paths.set(pathname, index)
  })
  const templates = screens.map(({ html, links, theme, bodyClass, bodyStyle, styles }) => {
    const targets = links.map((url) => {
      const exact = screens.findIndex((screen) => screen.url === url)
      return exact >= 0 ? exact : (paths.get(new URL(url).pathname) ?? -1)
    })
    return `<template data-targets="${targets.join(",")}" data-styles="${styles.join(",")}" data-theme="${escapeHtml(theme)}" data-body-class="${escapeHtml(bodyClass)}" data-body-style="${escapeHtml(bodyStyle)}">\n${html}\n</template>`
  })
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(screens[0]!.title)}</title>
${sheets.join("\n")}
<style data-controls>
[data-screen-picker]{position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:min(18rem,90vw);padding:6px 10px;border:1px solid GrayText;border-radius:6px;font:14px system-ui;background:Canvas;color:CanvasText;appearance:auto}
[data-screen-link]{cursor:pointer}
</style></head>
<body>
<select aria-label="Captured screens" data-screen-picker ${screens.length === 1 ? "hidden" : ""}>${options.join("")}</select>
${templates.join("\n")}
<div data-screen style="display:contents"></div>
<script>
{
  const picker = document.querySelector("[data-screen-picker]")
  const screens = document.querySelectorAll("template[data-targets]")
  const sheets = document.querySelectorAll("style[data-sheet]")
  const view = document.querySelector("[data-screen]")
  function show(index) {
    const screen = screens[index]
    const targets = screen.dataset.targets.split(",")
    const styles = screen.dataset.styles.split(",")
    const controls = document.querySelector("style[data-controls]")
    sheets.forEach(sheet => sheet.remove())
    for (const id of styles) {
      if (id !== "") controls.before(sheets[id])
    }
    document.documentElement.className = screen.dataset.theme
    document.body.className = screen.dataset.bodyClass
    document.body.style.cssText = screen.dataset.bodyStyle
    view.replaceChildren(screen.content.cloneNode(true))
    for (const link of view.querySelectorAll("[data-link]")) {
      const target = Number(targets[link.dataset.link])
      if (target < 0) continue
      link.removeAttribute("inert")
      link.setAttribute("role", "link")
      link.tabIndex = 0
      link.dataset.screenLink = target
      link.onclick = event => { event.preventDefault(); show(target) }
      link.onkeydown = event => { if (event.key === "Enter") show(target) }
    }
    picker.selectedIndex = index
    scrollTo(0, 0)
  }
  picker.onchange = () => show(picker.selectedIndex)
  show(0)
}
</script>
</body></html>`
}
