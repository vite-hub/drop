import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import sharp from "sharp"

const TOLERANCE = 16

const blank = (width, height) => ({ width, height, data: Buffer.alloc(width * height * 3, 255) })

async function decode(png) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export async function stitch(shots, height) {
  const tiles = await Promise.all(shots.map(async ({ png, y }) => ({ ...(await decode(png)), y })))
  const page = blank(tiles[0].width, height ?? tiles[0].height)
  for (const { data, y, width } of tiles) data.copy(page.data, y * width * 3)
  return page
}

export function crop(image, box) {
  const x = Math.max(0, box.x)
  const y = Math.max(0, box.y)
  const right = Math.min(image.width, box.x + box.width)
  const bottom = Math.min(image.height, box.y + box.height)
  const out = blank(Math.max(0, right - x), Math.max(0, bottom - y))
  for (let row = 0; row < out.height; row++) {
    const from = ((y + row) * image.width + x) * 3
    image.data.copy(out.data, row * out.width * 3, from, from + out.width * 3)
  }
  return out
}

export function compare(a, b) {
  const width = Math.max(a.width, b.width)
  const height = Math.max(a.height, b.height)
  const diff = blank(width, height)
  let changed = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = x < a.width && x < b.width && y < a.height && y < b.height
      const i = (y * a.width + x) * 3
      const j = (y * b.width + x) * 3
      const same =
        inside &&
        Math.abs(a.data[i] - b.data[j]) <= TOLERANCE &&
        Math.abs(a.data[i + 1] - b.data[j + 1]) <= TOLERANCE &&
        Math.abs(a.data[i + 2] - b.data[j + 2]) <= TOLERANCE
      const o = (y * width + x) * 3
      if (same) diff.data.fill(200 + (a.data[i + 1] >> 3), o, o + 3)
      else {
        changed++
        diff.data.set([220, 0, 60], o)
      }
    }
  }
  return { percent: width * height ? (100 * changed) / (width * height) : 100, diff }
}

export async function save(path, { data, width, height }) {
  if (!width || !height) return
  mkdirSync(dirname(path), { recursive: true })
  await sharp(data, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(path)
}
