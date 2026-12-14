import type { ComputedRef, InjectionKey, Ref } from "vue"
export const formErrors: InjectionKey<Ref<Record<string, string>>> = Symbol("form-errors")
export const inputField: InjectionKey<{
  id: string
  name?: string
  invalid: ComputedRef<boolean>
  describedBy: ComputedRef<string | undefined>
}> = Symbol("field")
