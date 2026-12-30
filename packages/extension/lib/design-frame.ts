import { browser } from "wxt/browser"

export async function designFrame(tabId: number) {
  const [viewer] = await browser.scripting.executeScript({
    target: { tabId },
    func: () => {
      const frame = document.querySelector<HTMLIFrameElement>("iframe[data-drop-design]:not([inert])")
      if (!frame) return null
      const origin = frame.hasAttribute("srcdoc") ? location.origin : new URL(frame.src).origin
      const rect = frame.getBoundingClientRect()
      const x = rect.width / frame.offsetWidth
      const y = rect.height / frame.offsetHeight
      const viewport = {
        left: (rect.left + frame.clientLeft * x) / innerWidth,
        top: (rect.top + frame.clientTop * y) / innerHeight,
        width: (frame.clientWidth * x) / innerWidth,
        height: (frame.clientHeight * y) / innerHeight,
      }
      for (let index = 0; index < window.length; index++)
        if (window[index] === frame.contentWindow)
          return { index, origin, viewport, runner: frame.dataset.dropDesign === "runner" }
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
    func: (index: number, runner: boolean) => {
      if (!top) return null
      const design = top[index]
      if (!runner) return parent === top && window === design ? location.href : null
      return parent === design && window.frameElement?.matches("iframe#app:not([hidden])") ? location.href : null
    },
    args: [viewer.index, viewer.runner],
  })
  const frame = frames.find(({ result }) => result)
  if (!frame?.result || (frame.result !== "about:srcdoc" && new URL(frame.result).origin !== origin))
    throw new Error("Couldn't read the design. Wait for it to load and allow access to its site.")
  return { viewport: viewer.viewport, frameIds: [frame.frameId], url: frame.result }
}
