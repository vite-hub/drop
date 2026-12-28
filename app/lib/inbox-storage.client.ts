import { createLocalCache } from "vite-hub/sync/vue"
import { INBOX_COPY } from "#shared/inbox"

export function inboxCache(account: string) {
  return createLocalCache({
    account,
    name: INBOX_COPY,
    maxAge: 7 * 24 * 3600_000,
    maxEntries: 50,
    maxBytes: 16 * 1024 ** 2,
  })
}

export async function forgetInboxCopy(current?: string, leaving?: string) {
  let owner = leaving
  try {
    const saved = localStorage.getItem(INBOX_COPY)
    if (saved && saved !== current && (!leaving || saved === leaving)) {
      owner = saved
      localStorage.removeItem(INBOX_COPY)
    }
  } catch {
    // SAFETY: browsers can deny storage access even when IndexedDB is available.
  }
  if (owner)
    await inboxCache(owner)
      .clear()
      .catch(() => undefined)
}

export function rememberOwner(owner: string) {
  localStorage.setItem(INBOX_COPY, owner)
}
