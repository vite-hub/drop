import { defineHandler } from "vite-hub/server"
import { authProxy } from "../utils/proxy-auth"

export default defineHandler(() => ({ proxy: authProxy().enabled }))
