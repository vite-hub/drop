export function useAgentOwner() {
  const { drop } = injectDrop()!
  const { data: me } = useMe()
  return computed(() => {
    const detail = drop.data.value
    return me.value?.role === "admin" && Boolean(detail?.mine || detail?.canComment) && detail?.trashedAt === null
  })
}
