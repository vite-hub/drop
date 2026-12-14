import { promiseTimeout } from "@vueuse/core"
import * as v from "valibot"
import { draftOf } from "#shared/draft-paths"
import type { DropDetail, DropSummary, Viewer } from "#shared/types"
import type { EmbedCheck } from "~/utils/private-embeds"
import type { LiveRoom } from "~/composables/live-room"

const PublishedSchema = v.object({ id: v.string(), version: v.number(), name: v.string() })
type Published = v.InferOutput<typeof PublishedSchema>
const LintFailureSchema = v.object({
  problems: v.array(v.object({ severity: v.string(), line: v.number(), message: v.string() })),
})
const GoneSchema = v.object({ statusCode: v.literal(404) })

export function useLiveEditor(
  drop: Ref<DropDetail>,
  options: { publicView: boolean; refreshDetail: () => Promise<void> },
) {
  const notify = useNotify()
  const confirm = useConfirm()
  const router = useRouter()
  const documentId = ref<string>()
  const opening = ref(false)
  const saving = ref(false)
  const publishing = ref(false)
  const scope = effectScope()
  const room = shallowRef<LiveRoom>()
  const realtime = computed(() => room.value?.realtime)
  const editor = computed(() => room.value?.editor.value)
  const uploading = computed(() => room.value?.uploading.value ?? false)
  const editing = computed(() => Boolean(documentId.value))
  const people = computed(() => realtime.value?.people.value ?? [])
  const { data: me } = useNuxtData<Viewer | null>(keys.me)

  const refused = ref<number>()
  const outOfReach = computed(
    () => editing.value && refused.value === undefined && realtime.value?.status.value !== "connected",
  )
  const lookDelay = ref(5_000)
  let lookGeneration = 0
  const look = useTimeoutFn(
    async () => {
      const generation = lookGeneration
      await checkDraft(generation)
      if (generation !== lookGeneration || !outOfReach.value) return
      lookDelay.value = 30_000
      look.start()
    },
    lookDelay,
    { immediate: false },
  )
  watch(outOfReach, (away) => {
    lookGeneration++
    look.stop()
    lookDelay.value = 5_000
    if (away) look.start()
  })
  async function checkDraft(generation: number) {
    const id = documentId.value
    const draft = id ? draftOf(id) : null
    if (!draft) return
    const head = await $fetch<DropDetail>(`/api/drops/${draft.id}`).catch((error: unknown) =>
      v.is(GoneSchema, error) ? null : undefined,
    )
    if (generation !== lookGeneration || documentId.value !== id || !outOfReach.value) return
    if (head === undefined || (head && head.version === draft.version && head.canEdit)) return
    realtime.value?.provider.value?.disconnect()
    if (head && head.version > draft.version) {
      refused.value = head.version
      notify.say(`v${head.version} was published while you were editing`, {
        icon: "i-mingcute-history-line",
        action: { label: `Open v${head.version}`, onClick: () => void openRefused() },
      })
    } else {
      refused.value = 0
      notify.say("You can't edit this drop anymore", { icon: "i-mingcute-lock-line" })
    }
  }

  const reason = computed(() => realtime.value?.readOnlyReason.value)
  const writable = computed(() => drop.value.canEdit && refused.value === undefined && !reason.value)
  watch(
    [writable, editor],
    ([allowed, current], [before]) => {
      if (!allowed || !before) current?.setEditable(allowed, false)
    },
    { flush: "sync" },
  )
  watch(reason, (why) => {
    if (!why) return
    const message = {
      document: "This doc can't be edited in Drop",
      version: "Reload to get the latest editor",
      access: "You can't edit this drop anymore",
    }
    notify.say(message[why], { icon: "i-mingcute-lock-line" })
  })

  async function openLatest(id: string, edit = false, canNavigate?: () => boolean) {
    await refreshNuxtData([keys.drop(id), keys.comments(id)])
    if (canNavigate && !canNavigate()) return
    await navigateTo({ path: `${options.publicView ? "/d" : "/drops"}/${id}`, query: edit ? { edit: "1" } : {} })
  }

  let announced = ""
  watch(
    () => realtime.value?.provider.value,
    (provider, _, onCleanup) => {
      if (!provider) return
      const check = () => {
        for (const [clientId, state] of provider.awareness.getStates()) {
          const parsed = v.safeParse(v.object({ published: PublishedSchema }), state)
          const published = parsed.success ? parsed.output.published : undefined
          if (clientId === provider.awareness.clientID || !published) continue
          const key = `${published.id}@${published.version}`
          if (key === announced) continue
          announced = key
          notify.say(`${published.name} published v${published.version}`, {
            icon: "i-mingcute-arrow-right-up-line",
            action: { label: "Open", onClick: () => void openLatest(published.id, true) },
          })
        }
      }
      provider.awareness.on("change", check)
      onCleanup(() => provider.awareness.off("change", check))
    },
    { flush: "sync" },
  )

  watch(
    () => drop.value.canEdit,
    (allowed) => {
      if (allowed || !editing.value || refused.value !== undefined) return
      refused.value = 0
      realtime.value?.provider.value?.disconnect()
    },
    { flush: "sync" },
  )

  async function open() {
    if (editing.value || opening.value || publishing.value || !drop.value.canEdit) return
    const { id: dropId, version } = drop.value
    opening.value = true
    try {
      const [{ useLiveRoom }, { documentId: id }] = await Promise.all([
        import.meta.server
          ? Promise.reject(new Error("The editor opens in the browser."))
          : import("~/composables/live-room"),
        $fetch<{ documentId: string }>(`/api/drops/${dropId}/edit`, { method: "POST" }),
      ])
      if (!scope.active || !drop.value.canEdit || drop.value.id !== dropId || drop.value.version !== version) return
      const draft = draftOf(id)
      if (!draft || draft.id !== dropId) throw new Error("The server returned a draft for a different drop.")
      if (draft.version !== version) {
        notify.alert(
          `The editor opened v${draft.version}, but you're viewing v${version}`,
          "Reload this page, then try Edit again.",
        )
        return
      }
      room.value ??= scope.run(() => useLiveRoom(documentId, () => me.value))
      if (room.value) {
        room.value.edited.value = false
        room.value.unsaved.value = false
      }
      refused.value = undefined
      documentId.value = id
    } catch (error) {
      notify.fail("Couldn't open the editor", error)
    } finally {
      opening.value = false
    }
  }

  function close() {
    room.value?.editor.value?.destroy()
    if (room.value) room.value.editor.value = undefined
    documentId.value = undefined
  }

  async function mayClose() {
    if (!room.value?.unsaved.value) return true
    return await confirm({
      title: "Your last edits haven't saved",
      description:
        refused.value === undefined
          ? "You're offline, so they're still only in this tab. Closing the editor now loses them."
          : "These edits can't save anymore, so they're only in this tab. Closing the editor now loses them.",
      confirmLabel: "Close and lose them",
      destructive: true,
    })
  }

  async function leave() {
    const document = documentId.value
    if (!document || saving.value || publishing.value) return
    if (uploading.value) {
      notify.say("Wait for images to finish uploading before saving")
      return
    }
    const current = () => scope.active && documentId.value === document
    saving.value = true
    try {
      if (room.value?.unsaved.value) {
        if ((await mayClose()) && current()) close()
        return
      }
      if (!room.value?.edited.value || !writable.value) {
        close()
        return
      }
      const activeEditor = editor.value
      const beforeSave = activeEditor?.state.doc
      const connection = realtime.value
      if (!connection) throw new Error("The editor isn't connected. Try again when it reconnects.")
      const [error] = await connection.save()
      if (error) throw error
      if (!current()) return
      if (editor.value !== activeEditor || editor.value?.state.doc !== beforeSave || uploading.value) {
        notify.say("Your edits changed while saving. Save again to keep them.")
        return
      }
    } catch (error) {
      if (current()) notify.fail("Couldn't save your edits", error)
      return
    } finally {
      saving.value = false
    }
    close()
    await options.refreshDetail()
    if (scope.active && !editing.value && draftOf(document)?.id === drop.value.id) {
      notify.say("Saved. Publish it when it's ready", {
        icon: "i-mingcute-edit-2-line",
        action: { label: "Keep editing", onClick: () => void open() },
      })
    }
  }

  async function openRefused() {
    if (!(await mayClose())) return
    close()
    await openLatest(drop.value.id)
  }

  function lintRefused(error: unknown) {
    const errors = errorData(error, LintFailureSchema)?.problems.filter((problem) => problem.severity === "error")
    if (!errors?.length) return false
    notify.alert(
      errors.length === 1 ? "Couldn't publish: fix this line" : `Couldn't publish: fix ${errors.length} problems`,
      errors
        .slice(0, 3)
        .map((problem) => `Line ${problem.line}: ${problem.message}`)
        .join(" "),
    )
    return true
  }

  async function announcePublished(next: DropSummary & EmbedCheck) {
    notify.done(`Published v${next.version}`)
    notify.privateEmbeds(next)
    await refreshNuxtData([keys.drops, keys.tree, keys.pinned, keys.usage])
  }

  async function publishKept() {
    if (!drop.value.canEdit || editing.value || opening.value || publishing.value || !drop.value.unpublishedEdits)
      return
    const { id, version } = drop.value
    const route = router.currentRoute.value
    const canNavigate = () => scope.active && router.currentRoute.value === route && drop.value.id === id
    publishing.value = true
    try {
      const next = await $fetch<DropSummary & EmbedCheck & { unchanged?: boolean }>(`/api/drops/${id}/versions`, {
        method: "POST",
        body: { version },
      })
      if (next.unchanged) {
        notify.done("Nothing to publish: your edits match this version")
        if (canNavigate() && drop.value.version === version) await options.refreshDetail()
        return
      }
      await announcePublished(next)
      if (canNavigate() && drop.value.version === version) await openLatest(next.id, false, canNavigate)
    } catch (error) {
      if (lintRefused(error)) return
      const head = errorData(error, v.object({ head: v.object({ id: v.string(), version: v.number() }) }))?.head
      if (head) {
        notify.say(`v${head.version} was published while you were away. Open it to see it`, {
          icon: "i-mingcute-history-line",
          action: { label: `Open v${head.version}`, onClick: () => void openLatest(head.id) },
        })
        return
      }
      notify.fail("Couldn't publish", error)
    } finally {
      publishing.value = false
    }
  }

  async function publish(base?: number): Promise<void> {
    const document = documentId.value
    const draft = document && draftOf(document)
    const connection = realtime.value
    if (!draft || !connection || publishing.value || saving.value) return
    const current = () =>
      scope.active &&
      writable.value &&
      documentId.value === document &&
      drop.value.id === draft.id &&
      drop.value.version === draft.version
    if (!current()) return
    if (uploading.value) {
      notify.say("Wait for images to finish uploading before publishing")
      return
    }
    publishing.value = true
    try {
      const [error] = await connection.save()
      if (error) throw error
      if (!current()) return
      const next = await $fetch<DropSummary & EmbedCheck & { unchanged?: boolean }>(`/api/drops/${draft.id}/versions`, {
        method: "POST",
        body: { version: draft.version, force: base !== undefined, ...(base === undefined ? {} : { base }) },
      })
      if (next.unchanged) {
        notify.done("Nothing to publish: your edits match this version")
        return
      }
      const awareness = realtime.value?.provider.value?.awareness
      awareness?.setLocalStateField("published", {
        id: next.id,
        version: next.version,
        name: me.value?.name ?? "Someone",
      } satisfies Published)
      await announcePublished(next)
      await promiseTimeout(300)
      if (!current()) return
      close()
      await openLatest(next.id)
    } catch (error) {
      if (!current()) return
      if (lintRefused(error)) return
      const head = errorData(error, v.object({ head: v.object({ id: v.string(), version: v.number() }) }))?.head
      if (!head) {
        notify.fail("Couldn't publish", error)
        return
      }
      publishing.value = false
      const replace = await confirm({
        title: `v${head.version} was published while you were editing`,
        description: `Publishing now puts your edits on top of v${head.version}, replacing its changes.`,
        confirmLabel: "Publish anyway",
        destructive: true,
      })
      if (!current()) return
      if (replace) return await publish(head.version)
      notify.say(`v${head.version} is the latest version. Your edits stay here`, {
        icon: "i-mingcute-history-line",
        action: {
          label: `Open v${head.version}`,
          onClick: () => {
            close()
            void openLatest(head.id)
          },
        },
      })
    } finally {
      publishing.value = false
    }
  }

  watch([() => drop.value.id, () => drop.value.version], close, { flush: "sync" })
  onScopeDispose(close)

  return {
    editor,
    editing,
    opening,
    saving,
    publishing,
    uploading,
    people,
    status: computed(() => realtime.value?.status.value ?? "disconnected"),
    synced: computed(() => realtime.value?.synced.value ?? false),
    refused: readonly(refused),
    writable,
    open,
    close,
    leave,
    openRefused,
    publish,
    publishKept,
  }
}
