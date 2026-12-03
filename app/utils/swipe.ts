export type SwipeTrack = {
  x0: number
  y0: number
  axis: "x" | "y" | null
  dx: number
  points: { x: number; t: number }[]
}

const SLOP = 10
const RATIO = 1.5
const EDGE = 24
const FLICK = 0.5
const FLICK_MIN = 40
const SPAN = 0.35
const SPAN_MAX = 160
const WINDOW = 100

export function startSwipe(x: number, y: number, t: number, width: number): SwipeTrack | null {
  if (x < EDGE || x > width - EDGE) return null
  return { x0: x, y0: y, axis: null, dx: 0, points: [{ x, t }] }
}

export function moveSwipe(track: SwipeTrack, x: number, y: number, t: number) {
  const dx = x - track.x0
  const dy = y - track.y0
  if (!track.axis && Math.hypot(dx, dy) >= SLOP) track.axis = Math.abs(dx) > Math.abs(dy) * RATIO ? "x" : "y"
  if (track.axis !== "x") return null
  track.dx = dx
  track.points.push({ x, t })
  while (track.points.length > 2 && t - track.points[0]!.t > WINDOW) track.points.shift()
  return dx
}

function speed(track: SwipeTrack, t: number) {
  const first = track.points[0]!
  const last = track.points.at(-1)!
  if (t - last.t > WINDOW || last.t === first.t) return 0
  return (last.x - first.x) / (last.t - first.t)
}

export function endSwipe(track: SwipeTrack, t: number, width: number): -1 | 0 | 1 {
  if (track.axis !== "x") return 0
  const { dx } = track
  const v = speed(track, t)
  const far = Math.abs(dx) >= Math.min(width * SPAN, SPAN_MAX)
  const fast = Math.abs(v) >= FLICK
  const flung = fast && Math.abs(dx) >= FLICK_MIN && Math.sign(v) === Math.sign(dx)
  if (fast && !flung) return 0
  if (!far && !flung) return 0
  return dx < 0 ? 1 : -1
}

export const resisted = (dx: number) => Math.sign(dx) * Math.sqrt(Math.abs(dx)) * 3
