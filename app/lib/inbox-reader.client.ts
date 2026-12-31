import { INBOX_COPY, type InboxPage } from "../../shared/inbox"
import { inboxCache } from "./inbox-storage.client"

window.addEventListener("online", () => location.reload(), { once: true })
window.addEventListener("storage", (event) => {
  if (event.key === INBOX_COPY || event.key === null) location.reload()
})

async function read() {
  const owner = localStorage.getItem(INBOX_COPY)
  if (!owner) return
  const query = new URLSearchParams(location.search)
  const conversation = query.get("conversation")
  const folder = query.get("folder")
  const list = query.get("view") === "done" ? "inbox-done" : "inbox"
  const key = conversation ? `inbox-conversation:${conversation}` : folder ? `${list}:${folder}` : list
  const saved = await inboxCache(owner).get(key)
  if (!saved || owner !== localStorage.getItem(INBOX_COPY)) return
  // SAFETY: this version of the Inbox cache holds the text-only projection of each page.
  const page = saved.value as InboxPage
  document.getElementById("status")!.textContent =
    `Offline copy from ${new Date(saved.at).toLocaleString()}. Reconnect to send pending changes.`
  const main = document.querySelector("main")!
  for (const item of page.items) {
    const writer = item.author.agent ?? item.author.name
    const row = document.createElement("details")
    row.open = Boolean(conversation) || query.get("item") === item.id
    const title = document.createElement("summary")
    title.textContent = conversation ? writer : item.subject || item.drop?.title || writer
    const text = document.createElement("p")
    text.textContent = item.body
    row.append(title, text)
    main.append(row)
  }
}

void read().catch(() => undefined)
