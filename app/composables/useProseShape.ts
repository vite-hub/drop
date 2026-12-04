import { computed, type Ref } from "vue"

const year = 60 * 60 * 24 * 365

export function useProseShape(options: {
  fits: Ref<boolean>
  commentsLoaded: () => boolean
  hasArea: () => boolean
  drawingOrDrafting: () => boolean
}) {
  const choice = useCookie<boolean | null>("drop-prose-shape-choice", { maxAge: year, sameSite: "lax" })
  const legacy = useCookie<boolean | null>("drop-prose-shape", { watch: false })
  const proseShape = computed(
    () =>
      options.fits.value &&
      (choice.value ??
        (legacy.value === true || (options.commentsLoaded() && !options.hasArea() && !options.drawingOrDrafting()))),
  )
  const toggleShape = () => (choice.value = !proseShape.value)
  return { proseShape, toggleShape }
}
