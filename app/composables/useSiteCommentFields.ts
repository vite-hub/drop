import type { CommentFields, FieldValues } from "#shared/comment-fields"

function useSiteCommentFields(drop: () => { id: string; kind: string }, origin: () => string | undefined) {
  const site = computed(() => (drop().kind === "site" ? drop().id : null))
  const key = computed(() => `drop-comment-fields:${site.value}:${origin() ?? ""}`)
  const { data } = useAsyncData(
    key,
    () =>
      site.value
        ? $fetch<{ schema: CommentFields | null }>(`/api/drops/${encodeURIComponent(site.value)}/comment-fields`, {
            query: { origin: origin() },
          })
        : Promise.resolve({ schema: null }),
    { server: false },
  )
  const schema = computed(() => data.value?.schema ?? null)
  const chosen = ref<FieldValues>({})
  watch(key, () => (chosen.value = {}))
  const required = (name: string) => schema.value?.required?.includes(name) ?? false
  const values = computed(() => {
    const given: FieldValues = {}
    for (const [name, property] of Object.entries(schema.value?.properties ?? {}))
      if (chosen.value[name] !== undefined) given[name] = chosen.value[name]
      else if (property.type === "boolean" && required(name)) given[name] = false
    return given
  })
  const missing = computed(() =>
    (schema.value?.required ?? [])
      .filter((name) => values.value[name] === undefined)
      .map((name) => schema.value!.properties[name]!.title),
  )
  return {
    schema,
    values,
    missing,
    required,
    set(name: string, value: FieldValues[string] | undefined) {
      const { [name]: _, ...rest } = chosen.value
      chosen.value = value === undefined || value === "" ? rest : { ...rest, [name]: value }
    },
    take() {
      const taken = Object.keys(values.value).length ? { fields: values.value } : {}
      chosen.value = {}
      return taken
    },
    title: (name: string) => schema.value?.properties[name]?.title ?? name,
  }
}

export const [provideSiteCommentFields, injectSiteCommentFields] = createInjectionState(useSiteCommentFields)
