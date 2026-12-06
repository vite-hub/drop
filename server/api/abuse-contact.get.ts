import { defineHandler } from "vite-hub/server"
import { useServerEnv } from "vite-hub/env"
export default defineHandler((event) => ({ email: useServerEnv(event).drop.abuseEmail }))
