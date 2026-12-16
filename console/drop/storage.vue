<script setup>
// Workaround: vite-hub/vitehub#6995
import { computed, ref } from "vue"
import { useConsole } from "vite-hub/console/vue"
import formatBytes from "pretty-bytes"
import { KIND_LABELS } from "../../shared/drop-kind-labels.js"

const { call } = useConsole()
const { rows, unopened } = await call("drop.storage")
const labels = { current: "Current drops", history: "Earlier versions", apps: "App files", images: "Code images" }
const category = ref("")
const visible = computed(() => rows.filter((row) => !category.value || row.category === category.value))
const total = computed(() => visible.value.reduce((sum, row) => sum + row.bytes, 0))
const items = computed(() => visible.value.reduce((sum, row) => sum + row.items, 0))
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })
</script>

<template>
  <div class="drop-stats">
    <header>
      <h2>Retained storage</h2>
      <select v-model="category" aria-label="Category">
        <option value="">All categories</option>
        <option v-for="(label, value) in labels" :key="value" :value="value">{{ label }}</option>
      </select>
    </header>
    <p>{{ unopened.toLocaleString() }} active tracked drops not opened by their owner.</p>
    <p v-if="!items">No stored items in this category.</p>
    <template v-else>
      <dl aria-live="polite">
        <div>
          <dt>Stored</dt>
          <dd>{{ formatBytes(total) }}</dd>
        </div>
        <div>
          <dt>Items</dt>
          <dd>{{ items.toLocaleString() }}</dd>
        </div>
        <div>
          <dt>Mean size</dt>
          <dd>{{ formatBytes(total / items) }}</dd>
        </div>
      </dl>
      <table>
        <thead>
          <tr>
            <th>Format</th>
            <th>Items</th>
            <th>Size</th>
            <th>Share</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in visible" :key="`${row.category}-${row.kind}`">
            <th>{{ KIND_LABELS[row.kind] }}<small>{{ labels[row.category] }}</small></th>
            <td>{{ row.items.toLocaleString() }}</td>
            <td>{{ formatBytes(row.bytes) }}</td>
            <td>
              <span v-if="total" class="bar" aria-hidden="true"
                ><span :style="{ width: percent.format(row.bytes / total) }"></span
              ></span>
              {{ total ? percent.format(row.bytes / total) : "—" }}
            </td>
          </tr>
        </tbody>
      </table>
      <p>Includes attachments and items in the trash. Each app file counts once. Pending uploads are excluded.</p>
    </template>
  </div>
</template>

<style scoped src="./stats.css"></style>
<style scoped>
small {
  display: block;
  color: var(--muted-foreground);
}
.bar {
  float: left;
  width: min(14vw, 11rem);
  height: 0.375rem;
  background: var(--border);
  margin: 0.5rem 0 0 1rem;
}
.bar span {
  display: block;
  height: 100%;
  background: var(--ring);
}
td:last-child {
  width: min(14vw + 5rem, 16rem);
}
@media (max-width: 40rem) {
  td:last-child {
    width: auto;
  }
  .bar {
    display: none;
  }
}
</style>
