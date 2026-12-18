import { defineRealtime } from "vite-hub/realtime"

export default defineRealtime({
  authorize: true,
  scope: "user",
  document: false,
  awareness: false,
})
