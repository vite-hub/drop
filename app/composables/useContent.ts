import { createContentClient } from "vite-hub/content/client"

// SAFETY: Nuxt's $fetch is ofetch, which the content client calls with a path and fetch options; only its types differ.
export const useContent = <Name extends string>(source: Name) => createContentClient(source, { fetch: $fetch as never })
