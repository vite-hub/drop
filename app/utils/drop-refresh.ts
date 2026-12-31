import type { NuxtApp } from "#app"

const guards = new WeakMap<NuxtApp, Set<(id: string) => boolean>>()

export function dropRefreshGuards(app: NuxtApp) {
  let active = guards.get(app)
  if (!active) {
    active = new Set()
    guards.set(app, active)
  }
  return active
}

export function deferDropRefresh(app: NuxtApp, id: string) {
  return [...dropRefreshGuards(app)].some((defer) => defer(id))
}
