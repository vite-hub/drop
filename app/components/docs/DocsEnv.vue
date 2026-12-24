<script setup lang="ts">
const { extra = [] } = defineProps<{ extra?: Array<[name: string, what: string]> }>()

const COMMON: Array<[string, string]> = [
  ["GITHUB_CLIENT_ID", "Your GitHub OAuth app's client ID."],
  ["GITHUB_CLIENT_SECRET", "A client secret from the same app."],
  ["BETTER_AUTH_SECRET", "Signs sessions and agent tokens. One per deployment: openssl rand -base64 32"],
  [
    "VITEHUB_SECRET",
    "Optional. Encrypts the key that sends urgent alerts to the Android app, and names the origins of DROP_CONTENT_ORIGIN. Without it, phones get no alerts: openssl rand -base64 32",
  ],
  [
    "VITEHUB_MEMBERS",
    "Limits sign-in and MCP to admins and listed members. Public links still open for guests. List github:<id>, verified emails, @domains or github-org:<org>, separated by commas.",
  ],
  [
    "VITEHUB_ADMINS",
    "Optional. Names the admins, and the way back in if you lose the admin account. List github:<numeric id>, separated by commas. While it is set, the first person to sign in is not made admin.",
  ],
  [
    "DROP_MODE",
    "Defaults to personal. Set team to let teammates find shared drops in the Team tab. Both modes give new top-level drops a public link by default.",
  ],
  [
    "DROP_PUBLIC_LINKS",
    "Optional. Set false to turn public links off. A public link stays open until someone changes the share.",
  ],
]
const rows = computed(() => [...COMMON, ...extra])
</script>

<template>
  <div class="overflow-x-auto rounded-lg border border-default">
    <table>
      <thead>
        <tr>
          <th>Variable</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="[name, what] in rows" :key="name">
          <td class="font-mono text-xs">{{ name }}</td>
          <td>{{ what }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
