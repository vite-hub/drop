<script setup>
// Workaround: vite-hub/vitehub#6995
import { computed, ref } from "vue"
import { useConsole } from "vite-hub/console/vue"
import { DAY_MS } from "../../shared/day.js"
import { KIND_LABELS } from "../../shared/drop-kind-labels.js"

const { call } = useConsole()
const { until, rows } = await call("drop.analytics", { days: 30 })
const days = ref(30)
const format = ref("")
const selected = ref(/** @type {number | undefined} */ (undefined))
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })
const sources = {
  explicit: "Agent (requested)",
  implicit: "Agent (unrequested)",
  unknown: "Unknown source",
  browser: "Browser",
}
const formats = [...new Set(rows.map((row) => row.kind))].sort()

/** @param {typeof rows} group */
function totals(group) {
  const published = group.reduce((sum, row) => sum + row.published, 0)
  const eligible = group.reduce((sum, row) => sum + row.eligible, 0)
  const opened = group.reduce((sum, row) => sum + row.opened, 0)
  return { published, eligible, opened, rate: eligible ? percent.format(opened / eligible) : "—" }
}

const start = computed(() => until - days.value * DAY_MS)
const filtered = computed(() =>
  rows.filter((row) => row.day >= start.value && (!format.value || row.kind === format.value)),
)
const daily = computed(() =>
  Array.from({ length: days.value }, (_, i) => {
    const day = start.value + i * DAY_MS
    return { day, ...totals(filtered.value.filter((row) => row.day === day)) }
  }),
)
const peak = computed(() => Math.max(1, ...daily.value.map((row) => row.published)))
const visible = computed(() =>
  selected.value === undefined ? filtered.value : filtered.value.filter((row) => row.day === selected.value),
)
const summary = computed(() => totals(visible.value))
const breakdown = computed(() =>
  Object.entries(sources)
    .map(([source, label]) => ({
      label,
      ...totals(visible.value.filter((row) => row.source === source)),
    }))
    .filter((row) => row.published),
)
</script>

<template>
  <div class="drop-stats">
    <header>
      <h2>First publications</h2>
      <select v-model="format" aria-label="Format" @change="selected = undefined">
        <option value="">All formats</option>
        <option v-for="kind in formats" :key="kind" :value="kind">{{ KIND_LABELS[kind] }}</option>
      </select>
      <select v-model="days" aria-label="Period" @change="selected = undefined">
        <option :value="7">7 days</option>
        <option :value="30">30 days</option>
      </select>
    </header>
    <p v-if="!filtered.length">No drops were published in this period for the selected format.</p>
    <template v-else>
      <dl aria-live="polite">
        <div>
          <dt>Published</dt>
          <dd>{{ summary.published.toLocaleString() }}</dd>
        </div>
        <div>
          <dt>Opened in 24h</dt>
          <dd>{{ summary.eligible ? summary.opened.toLocaleString() : "—" }}</dd>
        </div>
        <div>
          <dt>Open rate</dt>
          <dd>{{ summary.rate }}</dd>
        </div>
      </dl>
      <div class="days" role="group" aria-label="Filter by publication date">
        <button
          v-for="row in daily"
          type="button"
          :key="row.day"
          :title="`${date.format(row.day)} · ${row.published} published`"
          :aria-pressed="selected === row.day"
          :disabled="!row.published"
          @click="selected = selected === row.day ? undefined : row.day"
        >
          <span :style="{ height: `${(100 * row.published) / peak}%` }"></span>
        </button>
      </div>
      <div class="axis">
        <span>{{ date.format(start) }}</span>
        <button
          v-if="selected !== undefined"
          type="button"
          aria-label="Clear selected day"
          @click="selected = undefined"
        >
          {{ date.format(selected) }} ×
        </button>
        <span v-else>Select a day</span>
        <span>{{ date.format(until - DAY_MS) }}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Published</th>
            <th>Opened</th>
            <th>Rate</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in breakdown" :key="row.label">
            <th>{{ row.label }}</th>
            <td>{{ row.published.toLocaleString() }}</td>
            <td>{{ row.eligible ? `${row.opened.toLocaleString()} / ${row.eligible.toLocaleString()}` : "—" }}</td>
            <td>{{ row.rate }}</td>
          </tr>
        </tbody>
      </table>
      <p>
        Each drop counts once, on its first publication date in UTC. The open rate shows how often owners opened a drop
        within 24 hours. It excludes drops less than a day old and those without tracking. Attachments, trash and
        quarantined drops are excluded.
      </p>
    </template>
  </div>
</template>

<style scoped src="./stats.css"></style>
<style scoped>
.days {
  display: flex;
  height: 10rem;
  background: repeating-linear-gradient(to top, var(--border) 0 1px, transparent 1px 25%);
}
.days button {
  flex: 1;
  display: flex;
  align-items: end;
  justify-content: center;
}
.days span {
  width: 82%;
  max-width: 4rem;
  border-radius: 0.2rem 0.2rem 0 0;
  background: var(--ring);
}
.days button:is(:hover, [aria-pressed="true"]) span {
  background: var(--foreground);
}
.days:has([aria-pressed="true"]) button[aria-pressed="false"] {
  opacity: 0.45;
}
.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 0.5rem;
  color: var(--muted-foreground);
  font-size: 0.75rem;
}
.axis button {
  font-weight: 600;
  color: var(--foreground);
}
</style>
