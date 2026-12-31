import { browser } from "wxt/browser"
import { toDataUrl } from "./assets"

const MAX_DRAWINGS = 6
const CAPTURE_INTERVAL = 550

type Background = "black" | "white"

async function showDrawing(index: number, background: Background, pause: number) {
  const canvas = globalThis.dropDrawings?.unpainted[index]
  if (!canvas?.isConnected) return null
  const parent = canvas.parentElement
  const saved = [canvas, parent].map((el) => [el, el?.getAttribute("style")] as const)
  const { width, height } = getComputedStyle(canvas)
  const [across, down] = [parseFloat(width), parseFloat(height)]
  const scale = Math.min(1, innerWidth / across, innerHeight / down)
  globalThis.dropDrawings!.restore = () => {
    canvas.removeAttribute("popover")
    for (const [el, style] of saved)
      if (typeof style === "string") el?.setAttribute("style", style)
      else el?.removeAttribute("style")
  }
  if (parent) {
    const box = parent.getBoundingClientRect()
    parent.style.setProperty("box-sizing", "border-box", "important")
    parent.style.setProperty("min-width", `${box.width}px`, "important")
    parent.style.setProperty("min-height", `${box.height}px`, "important")
  }
  canvas.style.cssText = Object.entries({
    all: "initial",
    display: "block",
    position: "fixed",
    inset: "0 auto auto 0",
    width,
    height,
    background,
    transform: `scale(${scale})`,
    "transform-origin": "0 0",
  })
    .map(([name, value]) => `${name}:${value}!important`)
    .join(";")
  canvas.popover = "manual"
  canvas.showPopover()
  await new Promise((resolve) => setTimeout(resolve, pause))
  return {
    width: canvas.width,
    height: canvas.height,
    across: (across * scale) / innerWidth,
    down: (down * scale) / innerHeight,
  }
}

function keepDrawing(index: number, drawing: string | null) {
  const drawings = globalThis.dropDrawings
  const canvas = drawings?.unpainted[index]
  drawings?.restore?.()
  if (drawing && canvas) drawings?.painted.set(canvas, drawing)
}

type Shown = NonNullable<Awaited<ReturnType<typeof showDrawing>>>

interface DrawingFrame {
  frameIds: number[]
  viewport: { left: number; top: number; width: number; height: number }
}

async function crop(
  screenshot: string,
  { width, height, across, down }: Shown,
  viewport = { left: 0, top: 0, width: 1, height: 1 },
) {
  const image = await createImageBitmap(await (await fetch(screenshot)).blob())
  const context = new OffscreenCanvas(width, height).getContext("2d")!
  context.drawImage(
    image,
    image.width * viewport.left,
    image.height * viewport.top,
    image.width * viewport.width * across,
    image.height * viewport.height * down,
    0,
    0,
    width,
    height,
  )
  image.close()
  return context
}

export function removeBackground(black: Uint8ClampedArray, white: Uint8ClampedArray) {
  for (let at = 0; at < black.length; at += 4) {
    const alpha = 255 - Math.max(0, white[at + 1]! - black[at + 1]!)
    for (let channel = at; channel < at + 3; channel++) black[channel] = alpha && (black[channel]! * 255) / alpha
    black[at + 3] = alpha
  }
}

async function photograph(tabId: number, windowId: number, index: number, design?: DrawingFrame) {
  const target = { tabId, frameIds: design?.frameIds }
  const shoot = async (background: Background) => {
    const [frame] = await browser.scripting.executeScript({
      target,
      func: showDrawing,
      args: [index, background, CAPTURE_INTERVAL],
    })
    if (!frame?.result || !(await browser.tabs.get(tabId)).active) throw new Error("The drawing isn't on screen.")
    return crop(await browser.tabs.captureVisibleTab(windowId, { format: "png" }), frame.result, design?.viewport)
  }
  const keep = (drawing: string | null) =>
    browser.scripting.executeScript({ target, func: keepDrawing, args: [index, drawing] })
  try {
    const black = await shoot("black")
    await keep(null)
    const white = await shoot("white")
    const { width, height } = black.canvas
    const image = black.getImageData(0, 0, width, height)
    removeBackground(image.data, white.getImageData(0, 0, width, height).data)
    black.putImageData(image, 0, 0)
    await keep(await toDataUrl(await black.canvas.convertToBlob({ type: "image/png" })))
    return true
  } catch {
    await keep(null)
    return false
  }
}

export async function readDrawings(tabId: number, windowId: number, count: number, design?: DrawingFrame) {
  let read = 0
  const progress = (hidden: boolean) =>
    browser.scripting.executeScript({
      target: { tabId },
      func: (hide: boolean) => {
        const panel = globalThis.__dropProgressPanel
        if (panel) panel.style.visibility = hide ? "hidden" : ""
      },
      args: [hidden],
    })
  try {
    if (design) await progress(true)
    for (let index = 0; index < Math.min(count, MAX_DRAWINGS); index++)
      if (await photograph(tabId, windowId, index, design)) read++
    return count - read
  } finally {
    if (design) await progress(false)
  }
}
