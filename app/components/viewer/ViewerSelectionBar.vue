<script setup lang="ts">
import { CommentSelectionBar } from "vite-hub/ui"
import { EDITOR_TOOLS, type EditorTool } from "~/utils/editor-tools"

defineProps<{ canEdit: boolean }>()
const emit = defineEmits<{ comment: []; suggest: []; format: [tool: EditorTool] }>()
</script>

<template>
  <div data-slot="comment-selection-bar" role="toolbar" aria-label="Selected text" @mousedown.prevent>
    <div class="selection-tools">
      <CommentSelectionBar suggest @comment="emit('comment')" @suggest="emit('suggest')" />
      <template v-if="canEdit">
        <template v-for="(group, index) in EDITOR_TOOLS" :key="index">
          <div role="separator" aria-orientation="vertical" />
          <div role="group">
            <ViewerToolButton v-for="tool in group" :key="tool.icon" :tool="tool" @run="emit('format', tool)" />
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
