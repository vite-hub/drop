import { browser } from "wxt/browser"

export function nativeComment(open: boolean) {
  const target = document.querySelector("[data-drop-comment]")
  if (target)
    return !open || !target.dispatchEvent(new Event("drop-review:comment", { cancelable: true, bubbles: true }))

  const pill = document.querySelector("vitehub-pill")
  const button =
    pill
      ?.querySelector("vitehub-actions")
      ?.shadowRoot?.querySelector<HTMLButtonElement>('button[data-action="comments.comments"]') ??
    pill?.querySelector("vitehub-tool")?.shadowRoot?.querySelector<HTMLButtonElement>("button[data-comment-trigger]")
  if (!button || button.disabled) return false
  if (open && !button.hasAttribute("data-chosen") && button.getAttribute("aria-pressed") !== "true") button.click()
  return true
}

export async function pageComment(tabId: number, open: boolean) {
  const [frame] = await browser.scripting
    .executeScript({
      target: { tabId },
      func: nativeComment,
      args: [open],
    })
    .catch(() => [])
  return frame?.result === true
}
