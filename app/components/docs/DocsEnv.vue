<script setup lang="ts">
const { extra = [] } = defineProps<{ extra?: Array<[name: string, what: string]> }>()

const COMMON: Array<[string, string]> = [
  ["GITHUB_CLIENT_ID", "GitHub OAuth app client ID."],
  ["GITHUB_CLIENT_SECRET", "GitHub OAuth app client secret."],
  ["BETTER_AUTH_SECRET", "Signs sessions and agent tokens. Generate one per deployment: openssl rand -base64 32"],
  [
    "VITEHUB_SECRET",
    "Optional. Encrypts urgent Android alert keys and hashes DROP_CONTENT_ORIGIN subdomains. Without it, phone alerts stay off: openssl rand -base64 32",
  ],
  [
    "VITEHUB_MEMBERS",
    "Restricts sign-in and MCP to admins and listed entries. Public links still open for guests. Comma-separated github:<id>, verified emails, @domains, or github-org:<org>.",
  ],
  [
    "VITEHUB_ADMINS",
    "Optional. Comma-separated github:<numeric id> admins, also used for admin recovery. When set, the first user to sign in is not made admin.",
  ],
  [
    "DROP_MODE",
    "Defaults to personal. Set team to show shared drops in the Team tab. New top-level drops start with a public link in both modes.",
  ],
  [
    "DROP_PUBLIC_LINKS",
    "Optional. Set false to block new public links. Existing public links stay open until changed.",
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
