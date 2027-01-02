import { FRONTMATTER_FIELD } from "#shared/live-editor"
import type { EditorAnchors } from "~/composables/useEditorComments"
import * as v from "valibot"
import { draftOf, draftPath } from "#shared/draft-paths"
import type { DropDetail, Viewer } from "#shared/types"
import type { LiveRoom } from "~/composables/live-room"

const GoneSchema = v.object({ statusCode: v.literal(404) })

export function useLiveEditor(
  drop: Ref<DropDetail>,
  options: {
    publicView: boolean
    waitForComments?: () => Promise<void>
    refreshDetail: () => Promise<void>
  },
) {
  const notify = useNotify()
  const confirm = useConfirm()
  const documentId = ref<string>()
  const opening = ref(false)
  const saving = ref(false)
  const scope = effectScope()
  const room = shallowRef<LiveRoom>()
  const realtime = computed(() => room.value?.realtime)
  const editor = computed(() => room.value?.editor.value)
  const uploading = computed(() => room.value?.uploading.value ?? false)
  const editing = computed(() => Boolean(documentId.value))
  const saveError = computed(() => realtime.value?.saveStatus.value?.error)
  const hasPastedProperties = ref(false)
  watchEffect((onCleanup) => {
    const fields = realtime.value?.fields.value
    const update = () => {
      hasPastedProperties.value = typeof fields?.get(FRONTMATTER_FIELD) === "string"
    }
    update()
    fields?.observe(update)
    onCleanup(() => fields?.unobserve(update))
  })

  function saveWithoutPastedProperties() {
    if (!writable.value || saving.value || uploading.value || !saveError.value || !hasPastedProperties.value) return
    realtime.value?.fields.value?.delete(FRONTMATTER_FIELD)
    return save()
  }

  const refused = ref<number>()
  const atRisk = computed(
    () =>
      editing.value &&
      Boolean(
        room.value?.unsaved.value ||
        saving.value ||
        uploading.value ||
        saveError.value ||
        (refused.value !== undefined && room.value?.edited.value),
      ),
  )
  const { data: me } = useNuxtData<Viewer | null>(keys.me)

  const outOfReach = computed(
    () =>
      editing.value &&
      refused.value === undefined &&
      (realtime.value?.status.value !== "connected" || Boolean(saveError.value)),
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
    const head = await $fetch<DropDetail>(`/api/drops/${draft.id}`, { query: { omit: "content,html" } }).catch(
      (error: unknown) => (v.is(GoneSchema, error) ? null : undefined),
    )
    if (generation !== lookGeneration || documentId.value !== id || refused.value !== undefined) return
    if (head === undefined || (head?.canEdit && (head.liveDocumentId ?? draftPath(head.id, head.version)) === id))
      return
    realtime.value?.provider.value?.disconnect()
    if (head && head.version > drop.value.version) {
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

  async function openLatest(id: string) {
    await refreshNuxtData([keys.drop(id), keys.comments(id)])
    await navigateTo({ path: `${options.publicView ? "/d" : "/drops"}/${id}` })
  }

  watch(
    [() => realtime.value?.saveStatus.value?.digest, () => realtime.value?.saveStatus.value?.savedAt?.getTime()],
    async ([digest], [before]) => {
      if (!editing.value || saving.value || !digest || !before) return
      await options.refreshDetail()
    },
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

  let openGeneration = 0
  async function open() {
    if (editing.value || opening.value || !drop.value.canEdit) return
    const { id: dropId, version } = drop.value
    const generation = ++openGeneration
    opening.value = true
    try {
      const [{ useLiveRoom }, { documentId: id, version: head }] = await Promise.all([
        import.meta.server
          ? Promise.reject(new Error("The editor opens in the browser."))
          : import("~/composables/live-room"),
        $fetch<{ documentId: string; version: number }>(`/api/drops/${dropId}/edit`, { method: "POST" }),
        options.waitForComments?.(),
      ])
      if (generation !== openGeneration) return
      if (!scope.active || !drop.value.canEdit || drop.value.id !== dropId || drop.value.version !== version) return
      const draft = draftOf(id)
      if (!draft || draft.id !== dropId) throw new Error("The server returned a draft for a different drop.")
      if (head !== version) {
        notify.alert(
          `The editor opened v${head}, but you're viewing v${version}`,
          "Reload this page, then click where you want to type.",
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
      if (generation === openGeneration) notify.fail("Couldn't open the editor", error)
    } finally {
      if (generation === openGeneration) opening.value = false
    }
  }

  function close() {
    openGeneration++
    opening.value = false
    room.value?.editor.value?.destroy()
    if (room.value) room.value.editor.value = undefined
    documentId.value = undefined
  }

  async function mayClose() {
    if (!atRisk.value) return true
    return await confirm({
      title: "Your last edits haven't saved",
      description: "If you leave now, you may lose changes that are still in this tab.",
      confirmLabel: "Close and lose them",
      destructive: true,
    })
  }

  async function save() {
    const id = documentId.value
    const connection = realtime.value
    if (!id || !connection || saving.value || !writable.value) return false
    if (uploading.value) {
      notify.say("Wait for images to finish uploading")
      return false
    }
    const before = editor.value?.state.doc
    saving.value = true
    try {
      const [error] = await connection.save()
      if (error) throw error
      if (!scope.active || documentId.value !== id || before !== editor.value?.state.doc) return false
      await options.refreshDetail()
      return (
        scope.active &&
        documentId.value === id &&
        before === editor.value?.state.doc &&
        !uploading.value &&
        writable.value
      )
    } catch (error) {
      if (scope.active && documentId.value === id) {
        notify.fail("Couldn't save your edits", error)
        void checkDraft(lookGeneration)
      }
      return false
    } finally {
      saving.value = false
    }
  }

  async function flush() {
    if (!editing.value) return true
    if (saving.value) return false
    if (!writable.value || room.value?.unsaved.value) return mayClose()
    if (room.value?.edited.value || atRisk.value) return save()
    return true
  }

  async function leave() {
    const id = documentId.value
    if (!id || !(await flush()) || !scope.active || documentId.value !== id) return false
    close()
    return true
  }

  async function openRefused() {
    if (!(await mayClose())) return
    close()
    await openLatest(drop.value.id)
  }

  watch(() => drop.value.id, close, { flush: "sync" })
  watch(
    () => drop.value.version,
    (version) => {
      if (!editing.value || drop.value.liveDocumentId === documentId.value) return
      refused.value = version
      realtime.value?.provider.value?.disconnect()
    },
    { flush: "sync" },
  )
  onScopeDispose(close)

  function rememberSelectors(selectors: EditorAnchors) {
    const fields = realtime.value?.fields.value
    if (!fields || !writable.value) return
    fields.doc?.transact(() => {
      for (const [id, selector] of selectors) {
        const key = `anchor:${id}`
        if (JSON.stringify(fields.get(key)) !== JSON.stringify(selector)) fields.set(key, selector)
      }
    })
  }

  return {
    rememberSelectors,
    editor,
    editing,
    opening,
    saving,
    saveError,
    uploading,
    hasPastedProperties,
    saveWithoutPastedProperties,
    atRisk,
    status: computed(() => realtime.value?.status.value ?? "disconnected"),
    synced: computed(() => realtime.value?.synced.value ?? false),
    refused: readonly(refused),
    writable,
    open,
    cancelOpen: close,
    flush,
    leave,
    openRefused,
    save,
  }
}
