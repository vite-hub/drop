import type { EditorState, PluginKey } from "@tiptap/pm/state"

// Workaround: vite-hub/vitehub#8552
export const syncKey = (state: EditorState): PluginKey | undefined =>
  state.plugins.find((plugin) => String(Reflect.get(plugin, "key")).startsWith("y-sync$"))?.spec.key
