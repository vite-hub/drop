// A viewer holding the published document queues a refresh when another action updates its metadata.
const guards = new WeakMap<object, Set<(id: string) => boolean>>()

export function dropRefreshGuards(app: object) {
  let active = guards.get(app)
  if (!active) {
    active = new Set()
    guards.set(app, active)
  }
  return active
}

export function deferDropRefresh(app: object, id: string) {
  return [...dropRefreshGuards(app)].some((defer) => defer(id))
}
