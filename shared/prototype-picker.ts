export const PROTOTYPE = /<[a-z][^>]*\sdata-variant[\s=>]/i

export let picker: string | undefined
let pickerLoad: Promise<string> | undefined
export function loadPicker(): Promise<string> {
  return (pickerLoad ??= import("../skills/prototype/assets/picker.js?raw").then(
    (module) => (picker = module.default),
    (error: unknown) => {
      pickerLoad = undefined
      throw error
    },
  ))
}
export const awaitsPicker = (html: string) => picker === undefined && PROTOTYPE.test(html)
