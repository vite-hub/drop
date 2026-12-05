import { defineHandler, getRouterParam } from "vite-hub/server"
import { dropMarkdownResponse } from "../../../utils/drop-markdown"

export default defineHandler((event) => dropMarkdownResponse(event, getRouterParam(event, "link")!))
