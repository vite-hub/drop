export const APP_KEYS = ["new_tab", "close_tab", "next_tab", "previous_tab"] as const
export type AppKey = (typeof APP_KEYS)[number]

export const isAppKey = (key: string): key is AppKey => APP_KEYS.some((item) => item === key)

export const APP_KEY = String.raw`function appKey(e, allowed) {
  if (e.defaultPrevented || e.altKey) return "";
  const mac = /Macintosh;/.test(navigator.userAgent);
  const command = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const pressed = e.key.toLowerCase();
  const key = pressed === "tab" && e.ctrlKey ? (e.shiftKey ? "previous_tab" : "next_tab")
    : !command || e.shiftKey ? "" : pressed === "t" ? "new_tab" : pressed === "w" ? "close_tab" : "";
  return allowed.includes(key) ? key : "";
}`
