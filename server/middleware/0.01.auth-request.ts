import { defineMiddleware } from "vite-hub/server"
import { authRequest } from "../utils/logs"

export default defineMiddleware((event, next) => authRequest.run(event, next))
