export const APP_WINDOW = "(display-mode: standalone)"
export const APP_TABS_WINDOW = `${APP_WINDOW} and (min-width: 48rem)`

export const opensAppLinks = () => "launchQueue" in window

type AppMessage = { type: "find" } | { type: "here" } | { type: "opened"; href: string }

export function appChannel(receive: (message: AppMessage) => void) {
  const channel = new BroadcastChannel("drop-app")
  channel.addEventListener("message", (event: MessageEvent<AppMessage>) => receive(event.data))
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel only reaches its own origin
    send: (message: AppMessage) => channel.postMessage(message),
    close: () => channel.close(),
  }
}
