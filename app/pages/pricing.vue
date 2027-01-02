<script setup lang="ts">
const { data: plans } = await useFetch("/api/pricing")

const LICENSE_URL = "https://github.com/vite-hub/drop/blob/main/LICENSE"
const CONTACT = "mailto:hello@onmax.me?subject=Drop%20license"

const TIERS = [
  {
    name: "Free",
    price: "$0",
    items: ["1 or 2 people", "Self-host or use drop.vitehub.dev", "All Drop features"],
    action: { label: "Self-hosting guide", to: "/docs/self-host" },
  },
  {
    name: "Team",
    price: "$9",
    unit: "per member a month",
    items: ["3 or more people", "Self-host for your team", "All Drop features"],
    action: { label: "Email hello@onmax.me", to: CONTACT },
  },
]

const rows = computed(() => [
  { label: "Drops", free: "50", team: "Any number" },
  { label: "Storage", free: "100 MiB", team: "1 GiB per member" },
  { label: "Drops set to Forever", free: `${plans.value?.freeKept} at a time`, team: "Any number" },
  { label: "Team members", free: `Up to ${plans.value?.freeMembers}`, team: "Any number" },
  { label: "Team folders, comments, live editing, boards", free: "Yes", team: "Yes" },
])
</script>

<template>
  <DocsPage title="Pricing" lead="Free for one or two people. A team of 3 or more pays $9 per member a month.">
    <div class="grid gap-4 sm:grid-cols-2">
      <section
        v-for="tier in TIERS"
        :key="tier.name"
        :aria-labelledby="`tier-${tier.name}`"
        class="flex flex-col rounded-lg border border-default p-4"
      >
        <h2 :id="`tier-${tier.name}`" class="text-sm font-medium text-highlighted">{{ tier.name }}</h2>
        <p class="mt-3 flex items-baseline gap-1.5">
          <span class="text-3xl font-semibold tracking-tight text-highlighted">{{ tier.price }}</span>
          <span v-if="tier.unit" class="text-sm text-muted">{{ tier.unit }}</span>
        </p>
        <ul class="mt-5 flex-1 space-y-2 text-sm text-toned">
          <li v-for="item in tier.items" :key="item" class="flex gap-2">
            <Icon name="i-mingcute-check-line" class="mt-0.5 size-4 shrink-0 text-muted" />{{ item }}
          </li>
        </ul>
        <UiButton class="mt-6 self-start" variant="outline" size="sm" :label="tier.action.label" :to="tier.action.to" />
      </section>
    </div>

    <div class="docs-prose">
      <h2 id="who-counts">Who counts</h2>
      <p>
        <strong>Everyone with an account on, or who signs in to, any Drop run by you or for you counts</strong>, summed
        across all of those Drops. Your organization includes you, your employees and contractors, and every entity that
        controls, is controlled by, or is under common control with you. People outside your organization who only view
        or comment on shared content don't count. Agents act for the person who connected them and don't count on their
        own.
      </p>
      <h2 id="buy">Buying a license</h2>
      <p>
        <strong>Email <a :href="CONTACT">hello@onmax.me</a></strong> with your team size to get a license. Evaluating
        Drop is free at any size; teams of 3 or more need a license for production work.
      </p>
      <h2 id="license">The license</h2>
      <p>
        Drop is source-available under the <a :href="LICENSE_URL">Business Source License 1.1</a>: you can read, change,
        and run it under these terms. Each version becomes Apache-2.0 four years after release. Running Drop as a hosted
        service for others needs a license at any size.
      </p>
    </div>

    <div v-if="plans" class="docs-prose">
      <h2 id="this-drop">Teams on this Drop</h2>
      <table>
        <thead>
          <tr>
            <th><span class="sr-only">Limit</span></th>
            <th>Free</th>
            <th>Team, $9 per member a month</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label">
            <td>{{ row.label }}</td>
            <td>{{ row.free }}</td>
            <td>{{ row.team }}</td>
          </tr>
        </tbody>
      </table>
      <p>
        The Team plan includes a 14-day trial. Billing covers every member, the owner included, and adjusts as people
        join or leave. Stripe handles billing, sales tax, and VAT.
      </p>
    </div>
  </DocsPage>
</template>
