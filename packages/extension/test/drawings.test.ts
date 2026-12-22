import { expect, test } from "vite-plus/test"
import { removeBackground } from "../lib/drawings"

const over = ([red, green, blue, alpha]: number[], background: number) => [
  ...[red!, green!, blue!].map((color) => Math.round((color * alpha! + background * (255 - alpha!)) / 255)),
  255,
]

test("a drawing photographed on black and on white gets its own colors and transparency back", () => {
  const drawing = [
    [255, 153, 0, 255],
    [200, 0, 150, 128],
    [0, 0, 0, 0],
  ]
  const black = Uint8ClampedArray.from(drawing.flatMap((pixel) => over(pixel, 0)))
  removeBackground(black, Uint8ClampedArray.from(drawing.flatMap((pixel) => over(pixel, 255))))
  for (const [index, value] of drawing.flat().entries()) expect(Math.abs(black[index]! - value)).toBeLessThanOrEqual(2)
})
