import { awaitsPicker, loadPicker } from "#shared/prototype-picker"

export async function loadHtmlRuntime(source: string) {
  const [runtime] = await Promise.all([import("#shared/plan-runtime"), awaitsPicker(source) && loadPicker()])
  return runtime
}
