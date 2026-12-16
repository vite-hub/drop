import type { ReviewThread } from "./types"

export function imageRejection(file: File, reason: "type" | "size" | "count", maxFiles: number) {
  if (reason === "type") return "Images must be PNG, JPEG, WebP, or GIF."
  if (reason === "size") return `${file.name || "An image"} is over 4 MiB.`
  return `At most ${maxFiles} images.`
}

export function highlightedScreenshot(image: ImageBitmap, box: ReviewThread["box"], options?: ImageEncodeOptions) {
  const { width, height } = image
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext("2d")!
  ctx.drawImage(image, 0, 0)
  image.close()
  if (box?.ow && box.oh) {
    const stroke = Math.max(2, Math.round(Math.max(width, height) / 600))
    ctx.roundRect(
      (box.ox * width) / 1000,
      (box.oy * height) / 1000,
      (box.ow * width) / 1000,
      (box.oh * height) / 1000,
      stroke * 2,
    )
    ctx.lineWidth = stroke * 2
    ctx.strokeStyle = "white"
    ctx.stroke()
    ctx.lineWidth = stroke
    ctx.strokeStyle = "#0a0a0a"
    ctx.stroke()
  }
  return canvas.convertToBlob(options)
}
