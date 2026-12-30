import { browser } from "wxt/browser"

export async function designFrame(tabId: number) {
  const [viewer] = await browser.scripting.executeScript({
    target: { tabId },
    func: () => {
      const frame = document.querySelector<HTMLIFrameElement>("iframe[data-drop-design]:not([inert])")
      if (!frame) return null
      const origin = frame.hasAttribute("srcdoc") ? location.origin : new URL(frame.src).origin
      for (let index = 0; index < window.length; index++)
        if (window[index] === frame.contentWindow) return { index, origin }
      return null
    },
  })
  return viewer?.result
}

export async function designTarget(tabId: number, origin: string) {
  const viewer = await designFrame(tabId)
  if (viewer?.origin !== origin) throw new Error("The design changed. Reopen Drop and try again.")
  const frames = await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: (index: number) => (parent === top && window === parent[index] ? location.href : null),
    args: [viewer.index],
  })
  const frame = frames.find(({ result }) => result)
  if (!frame?.result || (frame.result !== "about:srcdoc" && new URL(frame.result).origin !== origin))
    throw new Error("Couldn't read the design. Wait for it to load and allow access to its site.")
  return { frameIds: [frame.frameId], url: frame.result }
}
