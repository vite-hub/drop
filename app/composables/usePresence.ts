import { PresenceSelection } from "#shared/frame-messages"
import type { DropComment, DropDetail } from "#shared/types"
import type { RealtimeRoom } from "vite-hub/realtime/client"
import * as v from "valibot"

export interface PresencePerson {
  id: string
  name: string
  image?: string
  color: string
  at: string | null
  typing?: Typing | null
  agent?: { owner: string; via?: string }
}

export interface PresenceCursor {
  key: string
  name: string
  color: string
  selector?: string
  x?: number
  y?: number
  typing?: boolean
  image?: string
  selection?: PresenceSelection
}

const Spot = v.object({ selector: v.pipe(v.string(), v.maxLength(1000)), x: v.number(), y: v.number() })
type Spot = v.InferOutput<typeof Spot>
const Typing = v.union([v.object({ thread: v.number() }), v.object({ spot: Spot })])
type Typing = v.InferOutput<typeof Typing>
const WatchNotice = v.object({
  type: v.literal("watch"),
  owner: v.string(),
  name: v.string(),
  via: v.optional(v.string()),
  image: v.nullable(v.string()),
  working: v.optional(v.object({ thread: v.number(), last: v.string() })),
})
const BoardNotice = v.object({ type: v.literal("board"), at: v.number() })

const PresenceState = v.object({
  active: v.fallback(v.optional(v.boolean()), undefined),
  at: v.fallback(v.nullish(v.string()), undefined),
  cursor: v.fallback(v.nullish(Spot), undefined),
  comments: v.fallback(v.optional(v.string()), undefined),
  typing: v.fallback(v.nullish(Typing), undefined),
  selection: v.fallback(v.nullish(PresenceSelection), undefined),
})
const stateOf = (state: unknown) => {
  const parsed = v.safeParse(PresenceState, state)
  return parsed.success ? parsed.output : {}
}

const IDLE_MS = 60_000

export function usePresence(
  drop: Ref<DropDetail>,
  options: { at: () => string | null; enabled: () => boolean; comments: () => DropComment[] },
) {
  const config = useRuntimeConfig()
  const { data: me } = useMe()
  const mounted = useMounted()
  const showCursors = useLocalStorage("drop-presence-cursors", true)
  const { idle, reset: activity } = useIdle(IDLE_MS)
  const visibility = useDocumentVisibility()
  const active = computed(() => !idle.value && visibility.value === "visible")

  const room = shallowRef<RealtimeRoom>()
  const tick = ref(0)
  const agentTick = ref(0)
  const notices = ref(0)
  const approvalNotices = ref(0)
  const boardNotice = shallowRef<{ at: number }>()
  const live = ref(false)
  const agents = new Map<
    string,
    { person: PresencePerson; until: number; work?: { thread: number; last: string; until: number } }
  >()
  const expiry = useIntervalFn(
    () => {
      const now = Date.now()
      for (const [id, agent] of agents) {
        if (agent.until <= now) agents.delete(id)
        else if (agent.work && agent.work.until <= now) agent.work = undefined
        else continue
        agentTick.value++
      }
      if (!agents.size) expiry.pause()
    },
    5000,
    { immediate: false },
  )

  function watching({ owner, name, via, image, working }: v.InferOutput<typeof WatchNotice>) {
    const id = JSON.stringify([owner, name, via])
    const work = working ? { ...working, until: Date.now() + 90_000 } : agents.get(id)?.work
    agents.set(id, {
      person: { id, name, image: image ?? undefined, agent: { owner, via }, color: "#737373", at: null },
      until: Date.now() + 60_000,
      work,
    })
    if (!expiry.isActive.value) expiry.resume()
    agentTick.value++
  }
  const commentsChange = ref(0)
  const tokens = new Set<string>()
  let connected = false
  function heard() {
    const snapshot = peerStates.value
    if (!snapshot) return
    let fresh = false
    for (const [clientId, { comments: token }] of snapshot.states) {
      if (!token || clientId === snapshot.current.clientId || tokens.has(token)) continue
      tokens.add(token)
      fresh = true
    }
    const online = snapshot.current.status() === "connected"
    if (fresh || (online && !connected)) commentsChange.value++
    connected = online
    live.value = online
  }
  let generation = 0
  let typed: string | null = null
  const typingTimer = useTimeoutFn(() => type(null), 4000, { immediate: false })
  let selected: { id: string; at: string | null; selection: PresenceSelection } | null = null
  function leave() {
    generation++
    agents.clear()
    agentTick.value++
    expiry.pause()
    typingTimer.stop()
    typed = null
    tokens.clear()
    connected = false
    live.value = false
    room.value?.destroy()
    room.value = undefined
  }

  watch(
    () => (mounted.value && config.public.realtime && me.value && options.enabled() ? drop.value.id : null),
    async (id) => {
      leave()
      const current = generation
      if (!id || !me.value) return
      const found = await $fetch<{ room: string }>(`/api/drops/${id}/presence`).catch((error: unknown) => {
        reportClientError("presence", error, { drop: id })
        return null
      })
      if (!found || current !== generation) return
      const { connectRealtimeRoom } = await import("vite-hub/realtime/client")
      if (current !== generation) return
      const joined = connectRealtimeRoom("presence", found.room, {
        params: { drop: id },
        identity: { id: me.value.id, name: me.value.name, ...(me.value.image ? { image: me.value.image } : {}) },
      })
      joined.setLocal("active", active.value)
      const at = options.at()
      joined.setLocal("at", at)
      if (selected?.id === id && selected.at === at) joined.setLocal("selection", selected.selection)
      joined.onUpdate(() => {
        tick.value++
        heard()
      })
      joined.onNotice((body) => {
        if (current !== generation) return
        const notice = v.safeParse(WatchNotice, body)
        if (notice.success) return watching(notice.output)
        const board = v.safeParse(BoardNotice, body)
        if (board.success) boardNotice.value = board.output
        else if (body && typeof body === "object" && "type" in body && body.type === "approval") approvalNotices.value++
        else notices.value++
      })
      room.value = joined
    },
    { immediate: true },
  )
  onScopeDispose(leave)
  watch(active, (value) => {
    if (!value) type(null)
    room.value?.setLocal("active", value)
  })
  watch(
    [() => drop.value.id, options.at],
    ([, at]) => {
      selected = null
      room.value?.setLocal("selection", null)
      room.value?.setLocal("cursor", null)
      type(null)
      room.value?.setLocal("at", at)
    },
    { flush: "sync" },
  )

  const peerStates = computed(() => {
    void tick.value
    const current = room.value
    if (!current) return null
    const states = new Map<number, ReturnType<typeof stateOf>>()
    for (const [clientId, raw] of current.states()) states.set(clientId, stateOf(raw))
    return { current, people: current.people(), states }
  })

  function openThread(thread: number) {
    for (const item of options.comments()) if (item.n === thread && !item.resolved) return item
  }

  const agentPeople = computed(() => {
    void agentTick.value
    const list: PresencePerson[] = []
    for (const { person, work } of agents.values()) {
      const comment = work && openThread(work.thread)
      const working = work && comment && (comment.replies.at(-1)?.id ?? comment.messageId) === work.last
      list.push({ ...person, typing: working ? { thread: comment.n } : null })
    }
    return list
  })

  const people = computed<PresencePerson[]>((previous) => {
    const snapshot = peerStates.value
    if (!snapshot) return []
    const { current, people: peers, states } = snapshot
    const byId = new Map<string, PresencePerson>()
    for (const person of peers) {
      if (person.clientId === current.clientId || person.id === me.value?.id) continue
      const state = states.get(person.clientId) ?? {}
      if (state.active === false) continue
      const typing = (state.at ?? null) === options.at() ? state.typing : null
      if (byId.has(person.id) && !typing) continue
      byId.set(person.id, {
        id: person.id,
        name: person.name,
        ...(person.image ? { image: person.image } : {}),
        color: person.color,
        at: state.at ?? null,
        typing,
      })
    }
    for (const person of agentPeople.value) byId.set(person.id, person)
    const list = [...byId.values()]
    return previous && JSON.stringify(previous) === JSON.stringify(list) ? previous : list
  })

  const cursors = computed<PresenceCursor[]>(() => {
    const snapshot = peerStates.value
    if (!snapshot) return []
    const { people: peers, states } = snapshot
    const here = options.at()
    const list: PresenceCursor[] = []
    const byClient = new Map(peers.map((person) => [person.clientId, person]))
    for (const [clientId, state] of states) {
      const person = byClient.get(clientId)
      const { at, cursor, typing, selection, active: online } = state
      const draft = typing && "spot" in typing && online !== false ? typing.spot : null
      if (!draft && !showCursors.value) continue
      const spot = draft ?? cursor
      if (!person || person.id === me.value?.id || (at ?? null) !== here || !(spot || selection)) continue
      list.push({
        key: String(clientId),
        name: person.name,
        color: person.color,
        ...spot,
        ...(draft ? { typing: true, image: person.image } : {}),
        ...(selection && showCursors.value ? { selection } : {}),
      })
    }
    return list
  })

  const sharing = computed(() => {
    const snapshot = peerStates.value
    if (!snapshot) return false
    const here = options.at()
    return snapshot.people.some(({ id, clientId }) => {
      const state = snapshot.states.get(clientId)
      return id !== me.value?.id && state?.active !== false && (state?.at ?? null) === here
    })
  })
  watch(sharing, (share) => {
    if (!share) point(null)
  })
  const threads = computed((previous?: Map<number, { name: string; image?: string; label: string }>) => {
    const entries = new Map<number, { name: string; image?: string; label: string }>()
    for (const { name, image, typing, agent } of people.value) {
      if (!typing || !("thread" in typing)) continue
      entries.set(typing.thread, { name, image, label: agent ? "Working" : "Typing" })
    }
    return previous && JSON.stringify([...previous]) === JSON.stringify([...entries]) ? previous : entries
  })

  function point(spot: Spot | null) {
    if (room.value && (sharing.value || spot === null)) room.value.setLocal("cursor", spot)
  }

  function select(selection: PresenceSelection | null) {
    selected = selection && { id: drop.value.id, at: options.at(), selection }
    room.value?.setLocal("selection", selection)
  }

  function type(target: Typing | null) {
    if (!room.value) return
    if (target) typingTimer.start()
    else typingTimer.stop()
    const key = target && JSON.stringify(target)
    if (key === typed) return
    typed = key
    room.value.setLocal("typing", target)
  }

  function commented() {
    room.value?.setLocal("comments", crypto.randomUUID())
  }

  return {
    people,
    threads,
    cursors,
    sharing,
    showCursors,
    point,
    select,
    type,
    activity,
    commented,
    commentsChange,
    approvalNotices,
    boardNotice,
    live,
    notices,
  }
}

export type Presence = ReturnType<typeof usePresence>
