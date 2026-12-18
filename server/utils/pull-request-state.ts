import { defineCachedFunction } from "nitro/cache"
import { decodeHTML } from "entities"
import type { H3Event } from "vite-hub/server"
import * as v from "valibot"
import { pullRequestOf } from "#shared/resources"

type PullState = "open" | "draft" | "merged" | "closed"

const PullRequest = v.object({
  state: v.picklist(["open", "closed"]),
  draft: v.optional(v.boolean()),
  merged: v.optional(v.boolean()),
})

const LOOKS: Record<PullState, { label: string; light: string; dark: string; path: string }> = {
  open: {
    label: "Open",
    light: "#1a7f37",
    dark: "#3fb950",
    path: "M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25m5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354M3.75 2.5a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5m0 9.5a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5m8.25.75a.75.75 0 1 0 1.5 0a.75.75 0 0 0-1.5 0",
  },
  draft: {
    label: "Draft",
    light: "#59636e",
    dark: "#9198a1",
    path: "M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1m9.5 14a2.25 2.25 0 1 1 0-4.5a2.25 2.25 0 0 1 0 4.5M2.5 3.25a.75.75 0 1 0 1.5 0a.75.75 0 0 0-1.5 0M3.25 12a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5m9.5 0a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5M14 7.5a1.25 1.25 0 1 1-2.5 0a1.25 1.25 0 0 1 2.5 0m0-4.25a1.25 1.25 0 1 1-2.5 0a1.25 1.25 0 0 1 2.5 0",
  },
  merged: {
    label: "Merged",
    light: "#8250df",
    dark: "#ab7df8",
    path: "M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.73 5.73 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218M4.25 13.5a.75.75 0 1 0 0-1.5a.75.75 0 0 0 0 1.5m8.5-4.5a.75.75 0 1 0 0-1.5a.75.75 0 0 0 0 1.5M5 3.25a.75.75 0 1 0 0 .005z",
  },
  closed: {
    label: "Closed",
    light: "#cf222e",
    dark: "#f85149",
    path: "M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1m9.5 5.5a.75.75 0 0 1 .75.75v3.378a2.251 2.251 0 1 1-1.5 0V7.25a.75.75 0 0 1 .75-.75m-2.03-5.273a.75.75 0 0 1 1.06 0l.97.97l.97-.97a.748.748 0 0 1 1.265.332a.75.75 0 0 1-.205.729l-.97.97l.97.97a.75.75 0 0 1-.018 1.042a.75.75 0 0 1-1.042.018l-.97-.97l-.97.97a.749.749 0 0 1-1.275-.326a.75.75 0 0 1 .215-.734l.97-.97l-.97-.97a.75.75 0 0 1 0-1.06ZM2.5 3.25a.75.75 0 1 0 1.5 0a.75.75 0 0 0-1.5 0M3.25 12a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5m9.5 0a.75.75 0 1 0 0 1.5a.75.75 0 0 0 0-1.5",
  },
}

const pullRequestState = defineCachedFunction(
  async (_event: H3Event | undefined, repo: string, number: number): Promise<PullState | null> => {
    try {
      const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${number}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "vitehub-drop" },
        signal: AbortSignal.timeout(3000),
      })
      const parsed = response.ok ? v.safeParse(PullRequest, await response.json()) : null
      if (!parsed?.success) return null
      const { state, draft, merged } = parsed.output
      return merged ? "merged" : state === "closed" ? "closed" : draft ? "draft" : "open"
    } catch {
      return null
    }
  },
  { name: "pull-request-state", maxAge: 300, swr: true, getKey: (_event, repo, number) => `${repo}#${number}` },
)

const icon = (state: PullState) => {
  const { label, light, dark, path } = LOOKS[state]
  const style = `color:light-dark(${light},${dark});width:1em;height:1em;margin:0 .3125em 0 0;border-radius:0;background:none;box-shadow:none;mix-blend-mode:normal;vertical-align:-.125em`
  return `<span title="${label}"><svg class="cp-img" data-pr-state="${state}" role="img" aria-label="${label}" viewBox="0 0 16 16" fill="currentColor" style="${style}"><path d="${path}"/></svg></span>`
}

const CHIP_ICON = /(<a class="cp" href="([^"]*)"[^>]*>)<img class="cp-img" src="[^"]*" alt="">/g

const pullOf = (href: string) => pullRequestOf(decodeHTML(href))
const keyOf = (pull: { repo: string; number: number }) => `${pull.repo}#${pull.number}`

export async function withPullRequestStates(html: string, event?: H3Event) {
  const unique = new Map<string, { repo: string; number: number }>()
  for (const [, , href] of html.matchAll(CHIP_ICON)) {
    const pull = pullOf(href!)
    if (pull) unique.set(keyOf(pull), pull)
  }
  if (!unique.size) return html
  const states = new Map<string, PullState | null>()
  await Promise.all(
    [...unique].map(async ([key, pull]) => states.set(key, await pullRequestState(event, pull.repo, pull.number))),
  )
  return html.replace(CHIP_ICON, (chip, open: string, href: string) => {
    const pull = pullOf(href)
    const state = pull && states.get(keyOf(pull))
    return state ? `${open}${icon(state)}` : chip
  })
}
