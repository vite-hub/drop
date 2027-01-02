import { generateNKeysBetween } from "fractional-indexing"

export const BOARD_EXTENSION = ".excalidraw"
export const BOARD_CONTENT_TYPE = "application/vnd.excalidraw+json"

export const BOARD_COLORS = [
  "black",
  "grey",
  "light-violet",
  "violet",
  "blue",
  "light-blue",
  "yellow",
  "orange",
  "green",
  "light-green",
  "light-red",
  "red",
  "white",
] as const
export const BOARD_ITEM_TYPES = ["note", "text", "box", "ellipse", "frame"] as const
type BoardColor = (typeof BOARD_COLORS)[number]

interface BoardItem {
  id: string
  type: (typeof BOARD_ITEM_TYPES)[number]
  text?: string
  in?: string
  x?: number
  y?: number
  w?: number
  h?: number
  color?: BoardColor
}
interface BoardEdge {
  from: string
  to: string
  label?: string
}
export interface BoardEdit {
  add?: BoardItem[]
  edges?: BoardEdge[]
  update?: (Partial<BoardItem> & { id: string })[]
  remove?: string[]
}

export interface BoardElement {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  version: number
  versionNonce: number
  isDeleted: boolean
  index?: string | null
  frameId?: string | null
  containerId?: string | null
  boundElements?: { id: string; type: string }[] | null
  text?: string
  originalText?: string
  name?: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
  customData?: {
    author?: string
    agent?: boolean
    kind?: string
    editedBy?: string
    fit?: boolean
    [key: string]: unknown
  }
  [key: string]: unknown
}

export interface Board {
  type: "excalidraw"
  version: 2
  source: string
  elements: BoardElement[]
  appState: Record<string, unknown>
  files: Record<string, unknown>
}

export type BoardIndexRepair = Pick<BoardElement, "id" | "version" | "versionNonce"> & {
  previousIndex: string | null
  index: string
}

const NOTE = 200
const GAP = 40

export function emptyBoard(): Board {
  return {
    type: "excalidraw",
    version: 2,
    source: "https://drop.vitehub.dev",
    elements: [],
    appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
    files: {},
  }
}

const ELEMENT_TYPES = new Set(["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text", "frame"])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isBoardElement(element: unknown): element is BoardElement {
  if (!isRecord(element)) return false
  return (
    typeof element.id === "string" &&
    element.id.length >= 1 &&
    element.id.length <= 100 &&
    typeof element.type === "string" &&
    ELEMENT_TYPES.has(element.type) &&
    typeof element.x === "number" &&
    Number.isFinite(element.x) &&
    typeof element.y === "number" &&
    Number.isFinite(element.y) &&
    typeof element.width === "number" &&
    Number.isFinite(element.width) &&
    typeof element.height === "number" &&
    Number.isFinite(element.height) &&
    typeof element.version === "number" &&
    Number.isInteger(element.version) &&
    element.version >= 1 &&
    typeof element.versionNonce === "number" &&
    Number.isInteger(element.versionNonce) &&
    typeof element.isDeleted === "boolean"
  )
}

export function parseBoard(text: string): Board {
  const raw: unknown = JSON.parse(text)
  if (!isRecord(raw) || raw.type !== "excalidraw" || !Array.isArray(raw.elements)) {
    throw new Error("Not a board.")
  }
  const elements: BoardElement[] = []
  for (const item of raw.elements) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.type !== "string") {
      throw new Error("Not a board.")
    }
    if (isBoardElement(item)) elements.push(item)
  }
  return { ...emptyBoard(), elements }
}

export const serializeBoard = (board: Board) => JSON.stringify(board)

export function mergeElements(
  board: Board,
  incoming: BoardElement[],
  author?: string,
  indexRepairs?: BoardIndexRepair[],
) {
  const at = new Map<string, number>()
  const duplicateIds = new Set<string>()
  for (const [position, { id }] of board.elements.entries()) {
    if (indexRepairs?.length && at.has(id)) duplicateIds.add(id)
    at.set(id, position)
  }
  let changed = 0
  for (const element of incoming) {
    const i = at.get(element.id)
    const stored = i === undefined ? undefined : board.elements[i]
    if (
      stored &&
      (stored.version > element.version ||
        (stored.version === element.version && stored.versionNonce <= element.versionNonce))
    )
      continue
    const by = stored ? stored.customData?.author : (element.customData?.author ?? author)
    const next = by ? { ...element, customData: { ...element.customData, author: by } } : element
    if (i === undefined) {
      at.set(element.id, board.elements.length)
      board.elements.push(next)
    } else board.elements[i] = next
    changed++
  }
  if (changed && indexRepairs) {
    for (const repair of indexRepairs) {
      const position = at.get(repair.id)
      if (position === undefined || duplicateIds.has(repair.id)) continue
      const stored = board.elements[position]!
      if (
        stored.version === repair.version &&
        stored.versionNonce === repair.versionNonce &&
        (stored.index ?? null) === repair.previousIndex
      ) {
        board.elements[position] = { ...stored, index: repair.index }
      }
    }
  }
  return changed
}

const PALETTE: Record<BoardColor, { stroke: string; fill: string }> = {
  black: { stroke: "#1e1e1e", fill: "#e9ecef" },
  grey: { stroke: "#868e96", fill: "#e9ecef" },
  "light-violet": { stroke: "#9c36b5", fill: "#eebefa" },
  violet: { stroke: "#6741d9", fill: "#d0bfff" },
  blue: { stroke: "#1971c2", fill: "#a5d8ff" },
  "light-blue": { stroke: "#0c8599", fill: "#99e9f2" },
  yellow: { stroke: "#f08c00", fill: "#ffec99" },
  orange: { stroke: "#e8590c", fill: "#ffd8a8" },
  green: { stroke: "#2f9e44", fill: "#b2f2bb" },
  "light-green": { stroke: "#099268", fill: "#96f2d7" },
  "light-red": { stroke: "#f08c8c", fill: "#ffc9c9" },
  red: { stroke: "#e03131", fill: "#ffc9c9" },
  white: { stroke: "#ced4da", fill: "#ffffff" },
}

const FONT = { family: 2, size: 16, lineHeight: 1.15 }
const LABEL = { line: FONT.size * FONT.lineHeight, padding: 16, char: 9 }

function textHeight(text: string, w: number) {
  const perLine = Math.max(1, Math.floor(w / LABEL.char))
  let lines = 0
  for (const paragraph of text.split("\n")) {
    lines++
    let used = 0
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (used && used + 1 + word.length > perLine) {
        lines++
        used = 0
      }
      lines += Math.ceil(word.length / perLine) - 1
      used = (used ? used + 1 : 0) + (word.length % perLine || perLine)
    }
  }
  return Math.ceil(lines * LABEL.line)
}

export function labelGrowth(text: string, w: number, h: number) {
  if (!text.trim()) return 0
  return Math.max(0, textHeight(text, w - LABEL.padding * 2) + LABEL.padding * 2 - h)
}

const random = () => Math.floor(Math.random() * 2 ** 31)

function makeElement(fields: Partial<BoardElement> & Pick<BoardElement, "id" | "type">): BoardElement {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: null,
    roundness: null,
    seed: random(),
    version: 1,
    versionNonce: random(),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...fields,
  }
}

const bump = (stored: BoardElement, fields: Partial<BoardElement>): BoardElement => ({
  ...stored,
  ...fields,
  version: stored.version + 1,
  versionNonce: random(),
  updated: Date.now(),
})

const textId = (id: string) => `${id}:text`

function labelFor(container: BoardElement, text: string, box: { x: number; y: number; w: number; h: number }) {
  const width = Math.max(1, box.w - LABEL.padding * 2)
  const height = textHeight(text, width)
  return makeElement({
    id: textId(container.id),
    type: "text",
    x: box.x + (box.w - width) / 2,
    y: box.y + (box.h - height) / 2,
    width,
    height,
    strokeColor: "#1e1e1e",
    frameId: container.frameId ?? null,
    text,
    originalText: text,
    fontSize: FONT.size,
    fontFamily: FONT.family,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: container.id,
    autoResize: true,
    lineHeight: FONT.lineHeight,
    customData: { ...container.customData, fit: true },
  })
}

const isFrame = (element: BoardElement) => element.type === "frame" || element.type === "magicframe"

function textOf(liveById: Pick<Map<string, BoardElement>, "get">, item: BoardElement) {
  if (isFrame(item)) return item.name ?? ""
  if (item.type === "text") return item.originalText ?? item.text ?? ""
  const bound = item.boundElements?.find((each) => each.type === "text")
  const text = bound ? liveById.get(bound.id) : undefined
  return text ? (text.originalText ?? text.text ?? "") : ""
}

function edgePoint(from: Box, to: Box) {
  const cx = from.x + from.w / 2
  const cy = from.y + from.h / 2
  const dx = to.x + to.w / 2 - cx
  const dy = to.y + to.h / 2 - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const t = Math.min(dx ? from.w / 2 / Math.abs(dx) : Infinity, dy ? from.h / 2 / Math.abs(dy) : Infinity)
  const gap = 8 / Math.hypot(dx, dy)
  return { x: cx + dx * (t + gap), y: cy + dy * (t + gap) }
}
interface Box {
  x: number
  y: number
  w: number
  h: number
}
const boxOf = (element: BoardElement): Box => ({ x: element.x, y: element.y, w: element.width, h: element.height })

const fail = (message: string): never => {
  throw new Error(message)
}

function pushGroup<K, V>(map: Map<K, V[]>, key: K, value: V) {
  let list = map.get(key)
  if (!list) {
    list = []
    map.set(key, list)
  }
  list.push(value)
  return list.length - 1
}

export function boardChanges(board: Board, edit: BoardEdit, author: string) {
  const allIds = new Set<string>()
  const liveElements: BoardElement[] = []
  const liveById = new Map<string, BoardElement>()
  let top: string | undefined
  let row = 0
  let hasTopItem = false
  for (const element of board.elements) {
    allIds.add(element.id)
    if (element.index && (top === undefined || element.index > top)) top = element.index
    if (!element.isDeleted) {
      liveElements.push(element)
      if (!liveById.has(element.id)) liveById.set(element.id, element)
      if (!element.containerId && !element.frameId && element.type !== "arrow") {
        const bottom = element.y + element.height
        if (!hasTopItem || bottom > row) row = bottom
        hasTopItem = true
      }
    }
  }
  if (hasTopItem) row += GAP * 2

  const put = new Map<string, BoardElement>()
  const current = (id: string) => put.get(id) ?? liveById.get(id)
  const change = (id: string, fields: Partial<BoardElement>) => {
    const stored = current(id)
    if (!stored) return
    put.set(id, put.has(id) ? { ...stored, ...fields } : bump(stored, fields))
  }
  const meta = { author, agent: true }

  const added = [...(edit.add ?? [])].sort((a, b) => Number(b.type === "frame") - Number(a.type === "frame"))
  const children = new Map<string, BoardItem[]>()
  const slotByItem = new Map<BoardItem, number>()
  for (const item of added) {
    if (item.in) slotByItem.set(item, pushGroup(children, item.in, item))
  }

  const sizeCache = new Map<BoardItem, { w: number; h: number }>()
  const frameLayoutCache = new Map<string, { widest: number; rowOffsets: number[]; totalHeight: number }>()
  const frameLayout = (frameId: string) => {
    const cached = frameLayoutCache.get(frameId)
    if (cached) return cached
    const kids = children.get(frameId) ?? []
    let widest = NOTE
    const rows: number[] = []
    for (let slot = 0; slot < kids.length; slot++) {
      const size = itemSize(kids[slot]!)
      if (size.w > widest) widest = size.w
      const rowIndex = Math.floor(slot / 4)
      const prev = rows[rowIndex] ?? 0
      if (size.h > prev) rows[rowIndex] = size.h
    }
    if (!rows.length) rows.push(NOTE)
    const rowOffsets: number[] = []
    let y = GAP * 1.5
    let totalHeight = GAP * 2
    for (const height of rows) {
      rowOffsets.push(y)
      y += height + GAP
      totalHeight += height + GAP
    }
    const layout = { widest, rowOffsets, totalHeight }
    frameLayoutCache.set(frameId, layout)
    return layout
  }
  const itemSize = (item: BoardItem): { w: number; h: number } => {
    const cached = sizeCache.get(item)
    if (cached) return cached
    let size: { w: number; h: number }
    if (item.type === "frame") {
      const kids = children.get(item.id) ?? []
      const columns = Math.min(Math.max(kids.length, 1), 4)
      const layout = frameLayout(item.id)
      size = {
        w: item.w ?? columns * (layout.widest + GAP) + GAP,
        h: item.h ?? layout.totalHeight,
      }
    } else if (item.type === "text") {
      const w = item.w ?? 400
      size = { w, h: item.h ?? textHeight(item.text ?? "", w) }
    } else {
      const w = item.type === "note" ? NOTE : (item.w ?? NOTE)
      const h = item.type === "note" ? NOTE : (item.h ?? NOTE)
      size = { w, h: h + labelGrowth(item.text ?? "", w, h) }
    }
    sizeCache.set(item, size)
    return size
  }

  for (const item of added) {
    if (!/^[\w-]{1,64}$/.test(item.id)) fail(`Item id "${item.id}" may only use letters, digits, _ and -.`)
    if (current(item.id) || allIds.has(item.id))
      fail(`The board already has an item "${item.id}". Pick another id, or change it with update.`)
    const frame = item.in ? current(item.in) : undefined
    if (item.in && (!frame || !isFrame(frame))) fail(`"${item.in}", which "${item.id}" goes in, isn't a frame.`)
    const slot = item.in ? (slotByItem.get(item) ?? -1) : -1
    const size = itemSize(item)
    let x = item.x
    let y = item.y
    if (x === undefined || y === undefined) {
      if (item.in && slot >= 0) {
        const layout = frameLayout(item.in)
        x ??= GAP + (slot % 4) * (layout.widest + GAP)
        y ??= layout.rowOffsets[Math.floor(slot / 4)]!
      } else {
        x ??= 0
        y ??= row
        row = y + size.h + GAP * 2
      }
    }
    if (frame) {
      x += frame.x
      y += frame.y
    }
    const palette = PALETTE[item.color ?? (item.type === "note" ? "yellow" : "black")]
    const base = { id: item.id, x, y, width: size.w, height: size.h, frameId: frame?.id ?? null, customData: meta }
    if (item.type === "frame") {
      put.set(item.id, makeElement({ ...base, type: "frame", name: item.text ?? "", strokeColor: "#bbb" }))
    } else if (item.type === "text") {
      const text = item.text ?? ""
      put.set(
        item.id,
        makeElement({
          ...base,
          type: "text",
          strokeColor: palette.stroke === PALETTE.white.stroke ? "#1e1e1e" : palette.stroke,
          text,
          originalText: text,
          fontSize: FONT.size,
          fontFamily: FONT.family,
          textAlign: "left",
          verticalAlign: "top",
          containerId: null,
          autoResize: false,
          lineHeight: FONT.lineHeight,
          customData: { ...meta, kind: "text", fit: true },
        }),
      )
    } else {
      const shape = makeElement({
        ...base,
        type: item.type === "ellipse" ? "ellipse" : "rectangle",
        roundness: item.type === "ellipse" ? { type: 2 } : { type: 3 },
        ...(item.type === "note"
          ? { strokeColor: palette.fill, backgroundColor: palette.fill, fillStyle: "solid" }
          : { strokeColor: palette.stroke }),
        customData: { ...meta, kind: item.type },
      })
      put.set(item.id, shape)
      if (item.text) {
        shape.boundElements = [{ id: textId(item.id), type: "text" }]
        put.set(textId(item.id), labelFor(shape, item.text, boxOf(shape)))
      }
    }
  }

  let liveByFrame: Map<string, BoardElement[]> | undefined
  const getLiveByFrame = () => {
    if (!liveByFrame) {
      liveByFrame = new Map()
      for (const element of liveElements) {
        if (element.frameId) pushGroup(liveByFrame, element.frameId, element)
      }
    }
    return liveByFrame
  }

  const moved = new Set<string>()
  for (const changeTo of edit.update ?? []) {
    const stored = current(changeTo.id)
    if (!stored || stored.containerId) fail(`The board has no item "${changeTo.id}".`)
    const item = stored!
    const frame = item.frameId ? current(item.frameId) : undefined
    const x = changeTo.x === undefined ? item.x : changeTo.x + (frame?.x ?? 0)
    const y = changeTo.y === undefined ? item.y : changeTo.y + (frame?.y ?? 0)
    const fields: Partial<BoardElement> = { x, y, customData: { ...item.customData, editedBy: author } }
    if (changeTo.w !== undefined && item.type !== "arrow") fields.width = changeTo.w
    if (changeTo.h !== undefined && item.type !== "arrow") fields.height = changeTo.h
    const kind = item.customData?.kind
    if (changeTo.color !== undefined) {
      const palette = PALETTE[changeTo.color]
      Object.assign(
        fields,
        kind === "note"
          ? { strokeColor: palette.fill, backgroundColor: palette.fill }
          : { strokeColor: palette.stroke },
      )
    }
    const previousText = textOf({ get: current }, item)
    const words = changeTo.text ?? previousText
    // Browser wrapping and measured heights are not part of a logical text edit.
    const unchanged = () =>
      words === previousText &&
      Object.entries(fields).every(([key, value]) => key === "customData" || item[key] === value)
    if (unchanged() && !["arrow", "line", "freedraw"].includes(item.type)) continue
    if (changeTo.text !== undefined) {
      if (isFrame(item)) fields.name = changeTo.text
      else if (item.type === "text")
        Object.assign(fields, {
          text: changeTo.text,
          originalText: changeTo.text,
          customData: { ...fields.customData, fit: true },
        })
      else if (item.type === "arrow" || item.type === "line" || item.type === "freedraw")
        fail(`"${changeTo.id}" is a ${item.type}, which holds no text.`)
    }
    if ((item.type === "rectangle" || item.type === "ellipse" || item.type === "diamond") && words) {
      const w = fields.width ?? item.width
      const minimum = kind === "note" ? NOTE : (changeTo.h ?? item.height)
      if (changeTo.text !== undefined || changeTo.w !== undefined || changeTo.h !== undefined)
        fields.height = minimum + labelGrowth(words, w, minimum)
    }
    if (item.type === "text" && (changeTo.text !== undefined || changeTo.w !== undefined) && changeTo.h === undefined)
      fields.height = textHeight(words, fields.width ?? item.width)
    // A requested height may already have been expanded to fit its label.
    if (unchanged()) continue
    change(item.id, fields)
    const now = current(item.id)!
    if (!isFrame(item) && item.type !== "text" && item.type !== "arrow") {
      const bound = item.boundElements?.find((b) => b.type === "text")?.id
      if (words || (bound && changeTo.text === "")) {
        const fresh = labelFor(now, words, boxOf(now))
        const old = bound ? current(bound) : undefined
        const { width, height, text, originalText } = fresh
        const at = { x: fresh.x, y: fresh.y }
        if (old)
          change(old.id, { ...at, width, height, text, originalText, customData: { ...old.customData, fit: true } })
        else {
          put.set(fresh.id, fresh)
          change(item.id, { boundElements: [...(now.boundElements ?? []), { id: fresh.id, type: "text" }] })
        }
      }
    }
    const dx = now.x - item.x
    const dy = now.y - item.y
    if (isFrame(item) && (dx || dy)) {
      const frameChildren = getLiveByFrame().get(item.id)
      if (frameChildren) {
        for (const child of frameChildren) {
          change(child.id, { x: child.x + dx, y: child.y + dy })
          moved.add(child.id)
        }
      }
    }
    moved.add(item.id)
  }

  for (const edge of edit.edges ?? []) {
    const from = current(edge.from)
    const to = current(edge.to)
    if (!from) fail(`An edge starts at "${edge.from}", which isn't on the board.`)
    if (!to) fail(`An edge ends at "${edge.to}", which isn't on the board.`)
    const id = `arrow-${random().toString(36)}`
    const path = arrowPath(from!, to!)
    const arrow = makeElement({ id, type: "arrow", customData: meta, roundness: { type: 2 } })
    Object.assign(arrow, path, {
      startBinding: { elementId: from!.id, focus: 0, gap: 8 },
      endBinding: { elementId: to!.id, focus: 0, gap: 8 },
      startArrowhead: null,
      endArrowhead: "arrow",
      elbowed: false,
      lastCommittedPoint: null,
    })
    put.set(id, arrow)
    for (const end of [from!, to!])
      change(end.id, { boundElements: [...(current(end.id)!.boundElements ?? []), { id, type: "arrow" }] })
    if (edge.label) {
      arrow.boundElements = [{ id: textId(id), type: "text" }]
      const [, [dx, dy]] = path.points
      const box = { x: path.x + dx / 2 - 100, y: path.y + dy / 2 - 20, w: 200, h: 40 }
      put.set(textId(id), labelFor(arrow, edge.label, box))
    }
  }

  if (moved.size > 0) {
    for (const arrow of liveElements) {
      if (arrow.type !== "arrow") continue
      const a = arrow.startBinding?.elementId
      const b = arrow.endBinding?.elementId
      if (!a || !b || (!moved.has(a) && !moved.has(b))) continue
      const from = current(a)
      const to = current(b)
      if (from && to) change(arrow.id, arrowPath(from, to))
    }
  }

  if (edit.remove?.length) {
    const byFrame = getLiveByFrame()
    const arrowsByEnd = new Map<string, BoardElement[]>()
    const byContainer = new Map<string, BoardElement[]>()
    for (const element of liveElements) {
      if (element.type === "arrow") {
        const start = element.startBinding?.elementId
        if (start) pushGroup(arrowsByEnd, start, element)
        const end = element.endBinding?.elementId
        if (end && end !== start) pushGroup(arrowsByEnd, end, element)
      }
      if (element.containerId) pushGroup(byContainer, element.containerId, element)
    }

    for (const ref of edit.remove) {
      const stored = current(ref)
      if (!stored || stored.containerId) fail(`The board has no item "${ref}".`)
      const doomed = new Set([ref])
      const frameChildren = byFrame.get(ref)
      if (frameChildren) for (const child of frameChildren) doomed.add(child.id)
      for (const id of doomed) {
        const arrows = arrowsByEnd.get(id)
        if (arrows) for (const arrow of arrows) doomed.add(arrow.id)
      }
      const doomedLabels: string[] = []
      for (const id of doomed) {
        const labels = byContainer.get(id)
        if (labels) for (const label of labels) doomedLabels.push(label.id)
      }
      for (const id of doomedLabels) doomed.add(id)
      for (const id of doomed) {
        if (put.has(id) && !allIds.has(id)) put.delete(id)
        else change(id, { isDeleted: true })
      }
    }
  }

  const placed: BoardElement[] = []
  for (const element of put.values()) {
    if (!allIds.has(element.id)) placed.push(element)
  }
  const keys = generateNKeysBetween(top ?? null, null, placed.length)
  for (let i = 0; i < placed.length; i++) placed[i]!.index = keys[i]
  return { put: [...put.values()] }
}

function arrowPath(from: BoardElement, to: BoardElement) {
  const start = edgePoint(boxOf(from), boxOf(to))
  const end = edgePoint(boxOf(to), boxOf(from))
  const dx = end.x - start.x || 1
  const dy = end.y - start.y
  // SAFETY: the array contains exactly the two numeric points constructed below.
  const points = [
    [0, 0],
    [dx, dy],
  ] as [[number, number], [number, number]]
  return {
    x: start.x,
    y: start.y,
    width: Math.abs(dx),
    height: Math.abs(dy),
    points,
  }
}

export function applyChanges(board: Board, put: BoardElement[]) {
  mergeElements(board, put)
  return board
}

export function boardFrames(board: Board) {
  const result: { id: string; name: string }[] = []
  for (const element of board.elements) {
    if (!element.isDeleted && !element.containerId && isFrame(element)) {
      result.push({ id: element.id, name: element.name || "Untitled frame" })
    }
  }
  return result
}

const round = (n: number) => Math.round(n)
const byPlace = (a: BoardElement, b: BoardElement) => a.y - b.y || a.x - b.x

export function boardOutline(board: Board) {
  const liveById = new Map<string, BoardElement>()
  const frames: BoardElement[] = []
  const shapes: BoardElement[] = []
  const links: BoardElement[] = []
  for (const element of board.elements) {
    if (element.isDeleted) continue
    if (!liveById.has(element.id)) liveById.set(element.id, element)
    if (element.containerId) continue
    if (element.type === "arrow") links.push(element)
    else {
      if (isFrame(element)) frames.push(element)
      shapes.push(element)
    }
  }
  const name = (id?: string) => {
    const item = id ? liveById.get(id) : undefined
    if (!item || item.containerId) return "nothing"
    const text = textOf(liveById, item)
    return text ? `${item.id} "${clip(text, 40)}"` : item.id
  }
  const line = (item: BoardElement, depth: number): string => {
    const by = item.customData?.author ? ` by ${item.customData.author}` : ""
    const at = `(${round(item.x)},${round(item.y)}${item.width ? ` ${round(item.width)}×${round(item.height)}` : ""})`
    const text = textOf(liveById, item)
    let head: string
    if (item.type === "arrow") {
      const label = text ? ` "${clip(text, 60)}"` : ""
      head = `arrow ${item.id}: ${name(item.startBinding?.elementId)} → ${name(item.endBinding?.elementId)}${label}${by}`
    } else if (isFrame(item)) {
      head = `frame ${item.id} "${text || "Untitled frame"}" ${at}${by}`
    } else {
      const kind = item.customData?.kind === "note" ? "note" : item.type === "freedraw" ? "drawing" : item.type
      head = `${kind} ${item.id}${text ? ` "${clip(text, 400)}"` : ""} ${at}${by}`
    }
    return "  ".repeat(depth) + head
  }
  frames.sort(byPlace)
  const byFrame = new Map<string, BoardElement[]>()
  for (const frame of frames) if (!byFrame.has(frame.id)) byFrame.set(frame.id, [])
  const loose: BoardElement[] = []
  for (const item of shapes) {
    const bucket = item.frameId ? byFrame.get(item.frameId) : undefined
    if (bucket) bucket.push(item)
    else if (!isFrame(item)) loose.push(item)
  }
  loose.sort(byPlace)
  const parts = frames.map((frame) => {
    const frameChildren = byFrame.get(frame.id)!
    frameChildren.sort(byPlace)
    return [line(frame, 0), ...frameChildren.map((item) => line(item, 1))].join("\n")
  })
  if (loose.length) parts.push(["Outside frames:", ...loose.map((item) => line(item, 1))].join("\n"))
  if (links.length) parts.push(["Arrows:", ...links.map((item) => line(item, 1))].join("\n"))
  return parts.join("\n\n") || "The board is empty."
}

export const boardText = (board: Board) => {
  const parts: string[] = []
  for (const element of board.elements) {
    if (element.isDeleted) continue
    const text = isFrame(element) ? (element.name ?? "") : (element.originalText ?? element.text ?? "")
    if (text) parts.push(text)
  }
  return parts.join("\n")
}

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ")
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
