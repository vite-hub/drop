import { defineHandler } from "vite-hub/server"

export default defineHandler((event) => {
  event.res.headers.set("X-Frame-Options", "DENY")
})
