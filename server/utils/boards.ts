import { and, eq, sql } from "drizzle-orm"
import { HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import {
  BOARD_CONTENT_TYPE,
  type Board,
  boardChanges,
  type BoardEdit,
  type BoardElement,
  type BoardIndexRepair,
  boardFrames,
  isBoardElement,
  mergeElements,
  parseBoard,
  serializeBoard,
} from "#shared/board"
import { actionRow } from "./drop-actions"
import { afterSave } from "./logs"
import type { AgentMetadata } from "#shared/agent"
import { base64, fromBase64 } from "#shared/utils/bytes"
import { blobCleanup, drops, dropTexts, dropVersions } from "../databases/default/index"
import { reviseDecisions } from "./decisions"
import { deleteBlobKeys, type DropRow, escapesFolder, MAX_FILE_BYTES, readText, storageFailure } from "./drops"
import type { Identity } from "./identity"
import { insertCurrentText, searchableText } from "./search"

export async function readBoard(drop: DropRow): Promise<Board> {
  if (drop.kind !== "board" || !drop.blobKey)
    throw new HTTPError({ status: 400, statusText: "That drop isn't a board." })
  try {
    return parseBoard(await readText(drop.blobKey))
  } catch (error) {
    if (HTTPError.isError(error)) throw error
    throw new HTTPError({ status: 500, statusText: "This board's file can't be read.", cause: error })
  }
}

function indexBoard(drop: DropRow, key: string, board: Board) {
  const searchText = searchableText(drop.kind, board)
  return afterSave(
    db.batch([
      insertCurrentText(drop.id, key, searchText).onConflictDoUpdate({
        target: dropTexts.dropId,
        set: { text: searchText },
        setWhere: sql`${dropTexts.text} is not ${searchText}`,
      }),
    ]),
    "board-saved",
    drop.id,
  )
}

const SAVE_ATTEMPTS = 6

export async function writeBoard(
  drop: DropRow,
  change:
    | { elements: unknown[]; indexRepairs?: BoardIndexRepair[]; who: Identity | null }
    | { edit: BoardEdit; who: Identity },
  agent?: AgentMetadata,
) {
  let stored = drop.blobKey
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    if (attempt)
      [{ stored } = { stored: null }] = await db
        .select({ stored: drops.blobKey })
        .from(drops)
        .where(eq(drops.id, drop.id))
        .limit(1)
    const board = await readBoard({ ...drop, blobKey: stored })
    let put: BoardElement[]
    if ("edit" in change) {
      try {
        ;({ put } = boardChanges(board, change.edit, change.who.actorName))
      } catch (error) {
        throw new HTTPError({ status: 400, message: error instanceof Error ? error.message : String(error) })
      }
    } else put = change.elements.filter(isBoardElement)
    const changed = mergeElements(
      board,
      put,
      change.who?.actorName,
      "indexRepairs" in change ? change.indexRepairs : undefined,
    )
    if (!changed) {
      const [current] = await db
        .select({ updatedAt: drops.updatedAt })
        .from(drops)
        .where(and(eq(drops.id, drop.id), eq(drops.blobKey, stored!)))
      if (!current) continue
      await indexBoard(drop, stored!, board)
      return { board, changed, updatedAt: current.updatedAt }
    }
    const text = serializeBoard(board)
    const bytes = new TextEncoder().encode(text)
    if (bytes.byteLength > MAX_FILE_BYTES)
      throw new HTTPError({ status: 413, statusText: "The board is over the 4 MiB limit. Split it into two boards." })
    const key = `${crypto.randomUUID()}.excalidraw`
    const [error] = await blob.put(key, bytes, { contentType: BOARD_CONTENT_TYPE })
    if (error) throw storageFailure(error)
    const now = Date.now()
    const untouched = eq(drops.blobKey, stored!)
    const update = db
      .update(drops)
      .set({
        blobKey: key,
        size: bytes.byteLength,
        updatedAt: now,
        decisionsRevisedAt: reviseDecisions(now),
      })
      .where(and(eq(drops.id, drop.id), untouched))
      .returning({ id: drops.id })
    const cleanup = db
      .insert(blobCleanup)
      .select(sql`select ${crypto.randomUUID()}, ${stored}, ${now + 60_000}
        from ${drops} where ${drops.id} = ${drop.id} and ${untouched}`)
      .onConflictDoNothing()
    let saved
    try {
      saved = change.who
        ? (await db.batch([actionRow(drop, change.who, "board", agent, now, untouched), cleanup, update]))[2]
        : (await db.batch([cleanup, update]))[1]
    } catch (saveError) {
      await afterSave(
        db
          .insert(blobCleanup)
          .select(sql`
          select ${crypto.randomUUID()}, ${key}, ${now + 60_000}
          where not exists (select 1 from ${drops} where ${drops.blobKey} = ${key})
            and not exists (select 1 from ${dropVersions} where ${dropVersions.blobKey} = ${key})
        `)
          .onConflictDoNothing(),
        "board-cleanup",
        drop.id,
      )
      saved = await db
        .select({ id: drops.id })
        .from(drops)
        .where(and(eq(drops.id, drop.id), eq(drops.blobKey, key)))
      if (!saved.length) throw saveError
    }
    if (!saved.length) {
      await deleteBlobKeys([key])
      continue
    }
    await indexBoard(drop, key, board)
    return { board, changed, updatedAt: now }
  }
  throw new HTTPError({ status: 409, statusText: "Other people are saving this board. Try again." })
}

const imageKey = (drop: DropRow, name: string) => (escapesFolder(name) ? null : `boards/${drop.id}/${name}.png`)
export const OVERVIEW = "overview"

export async function storeBoardImages(drop: DropRow, images: { frame: string; png: string }[]) {
  const board = await readBoard(drop)
  const frames = new Set(boardFrames(board).map((frame) => frame.id))
  for (const image of images) {
    if (image.frame !== OVERVIEW && !frames.has(image.frame)) continue
    const bytes = fromBase64(image.png)
    const key = imageKey(drop, image.frame)
    if (!key || bytes.byteLength > MAX_FILE_BYTES || bytes[0] !== 0x89 || bytes[1] !== 0x50) continue
    const [error] = await blob.put(key, bytes, { contentType: "image/png" })
    if (error) throw storageFailure(error)
  }
}

export async function boardImage(drop: DropRow, frame: string) {
  const key = imageKey(drop, frame)
  if (!key) return null
  const [error, file] = await blob.get(key)
  if (error?.code === "BLOB_NOT_FOUND") return null
  if (error) throw storageFailure(error)
  if (!file) return null
  return base64(new Uint8Array(await file.arrayBuffer()))
}
