import tailwindcss from "@tailwindcss/vite"
import { cpSync, existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { readForgeBuild } from "@vite-hub/forge/build/node"
import evlog from "evlog/nitro/v3"
import type { NuxtConfig } from "nuxt/schema"
import type { NuxtSecurityRouteRules } from "nuxt-security"
import { env } from "vite-hub/env"
import { CLIENT_IP_HEADERS, VIEWER_IP_HEADERS } from "./shared/client-ip.ts"
import { DROP_PAGE_ROUTES } from "./shared/csp.ts"
import { DEFAULT_EXPIRY_DAYS } from "./shared/expiry.ts"
import { DROP_PAGE_META } from "./shared/extension.ts"
import { ROBOTS_DISALLOW } from "./shared/robots.ts"
import {
  DEFAULT_FREE_KEPT,
  DEFAULT_FREE_TEAM_MEMBERS,
  DEFAULT_PRO_LIMITS,
  MAX_APP_BYTES,
  MAX_APP_FILES,
  PLANS,
} from "./shared/quotas.ts"
import { cloudflareTemplate } from "./scripts/cloudflare-template.ts"
import { deployment, type Host } from "./scripts/deployment.ts"
import { legacyViteHubRoutes } from "./scripts/legacy-vitehub-routes.ts"
import { serverAppRuntime } from "./scripts/server-app-runtime.ts"
import { evlogOptions } from "./scripts/logging.ts"
import { packMentions } from "./scripts/mention-package.ts"
import { parseNotes } from "./scripts/release-notes.mjs"

declare module "nuxt/schema" {
  interface RouteRuleConfigExtensions {
    security?: NuxtSecurityRouteRules
  }
}

const contentErrorHandler = fileURLToPath(new URL("./server/handlers/content-error.ts", import.meta.url))
const uploadErrorHandler = fileURLToPath(new URL("./server/handlers/upload-error.ts", import.meta.url))

const { host, database } = deployment()
if (!process.env.VITEHUB_HOST && process.env.DROP_HOST) process.env.VITEHUB_HOST = host === "vps" ? "node" : host
const databaseOnlyHealth = host === "vps" || host === "deno"
const healthRoute = "/api/health"

const version: string = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version
const notes = new URL(`./content/releases/${version}.md`, import.meta.url)
const releaseTitle = existsSync(notes) ? parseNotes(readFileSync(notes, "utf8")).title : ""
const release = {
  version,
  commit: (await readForgeBuild(fileURLToPath(new URL(".", import.meta.url)))).commit ?? "",
}
const liveEditing = host === "cloudflare" || host === "vps"

const files = {
  serve: { route: "/f", authorize: true, anonymous: true, headers: { "Cache-Control": "private, no-cache" } },
} as const

const mentionPackage = fileURLToPath(new URL("./.nuxt/drop-mentions", import.meta.url))

const HOSTED_D1 = "d634358e-4605-45ca-970f-d390584795a5"

const d1 = (fallback: string) => ({
  driver: "cloudflare" as const,
  databaseName: process.env.CLOUDFLARE_D1_DATABASE_NAME || fallback,
  databaseId: env({ source: env.source("CLOUDFLARE_D1_DATABASE_ID") }),
  cloudflare: { http: true },
})

const webhookHosts = host !== "deno" && process.env.DROP_WEBHOOK_HOSTS?.trim()
const webhookQueue = webhookHosts ? { queue: true } : {}
const allowDataLoss = [
  "20261218192509_drop_agent_machines",
  "20261219123840_drop_webhook_attempts",
  "20261219143013_drop_agent_sessions_and_feed",
  "20270102103846_drop_unused_columns_and_tables",
]
const webhookPlugin = {
  name: "drop-webhooks",
  vitehub: {
    webhooks: { memberEndpoints: true, events: true, reason: "Sends activity to each member's verified webhook." },
  },
}

const VITEHUB: Record<Host, NonNullable<NuxtConfig["vitehub"]>> = {
  cloudflare: {
    host: "cloudflare",
    blob:
      process.env.CLOUDFLARE_D1_DATABASE_ID === HOSTED_D1
        ? { ...files, binding: "BLOB_EEUR", bucketName: "vitehub-drop-eeur" }
        : files,
    browser: true,
    database: {
      driver: "cloudflare",
      databaseName: process.env.CLOUDFLARE_D1_DATABASE_NAME || cloudflareTemplate.d1_databases[0]!.database_name,
      databaseId:
        process.env.CLOUDFLARE_D1_DATABASE_ID ||
        cloudflareTemplate.d1_databases[0]!.database_id ||
        "00000000-0000-4000-8000-000000000000",
      readReplication: true,
      migrateOnDeploy: true,
    },
    kv: true,
    cache: { driver: "kv" },
    rateLimit: true,
    schedule: true,
    realtime: { driver: "cloudflare" },
    workflow: true,
    ...webhookQueue,
  },
  vercel: {
    host: "vercel",
    blob: { ...files, driver: "vercel", access: "private" },
    database: d1("vitehub-drop-vercel"),
    schedule: {
      timers: false,
      cron: {
        cleanup: "0 0 * * *",
        "agent-drafts": "0 0 * * *",
        "activity-events": "0 0 * * *",
        ...(webhookHosts ? { "events/sweep": "0 0 * * *" } : {}),
      },
    },
    realtime: false,
  },
  netlify: {
    host: "netlify",
    blob: files,
    database: d1("vitehub-drop-netlify"),
    schedule: { timers: false },
    realtime: false,
  },
  deno: {
    host: "deno",
    blob: {
      ...files,
      driver: "s3",
      bucket: process.env.S3_BUCKET || "drop",
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || "auto",
    },
    database: d1("vitehub-drop-deno"),
    schedule: false,
    realtime: false,
  },
  vps: {
    host: "node",
    blob: { ...files, driver: "fs", base: ".data/blob" },
    database:
      database === "sqlite"
        ? {
            connection: {
              url: env({ source: env.source("DROP_DATABASE_URL"), default: "file:.data/database/drop.db" }),
            },
            migrateOnStart: { backup: true, allowDataLoss },
          }
        : { ...d1("vitehub-drop-vps"), migrateOnStart: { allowDataLoss } },
    kv: { driver: "fs-lite", base: ".data/kv" },
    rateLimit: { driver: "memory" },
    schedule: { runtime: { driver: "process" } },
    realtime: { driver: "memory" },
    workflow: { sqlite: { path: ".data/workflows.db" } },
    queue: webhookHosts ? true : { driver: "local", base: ".data/queue" },
  },
}

type RouteRule = NonNullable<NuxtConfig["routeRules"]>[string]

const DROP_PAGE: RouteRule = {
  security: {
    headers: {
      contentSecurityPolicy: {
        "base-uri": false,
        "object-src": false,
        "form-action": false,
        "script-src": false,
        "script-src-attr": false,
        "style-src": false,
        "img-src": false,
        "font-src": false,
        "frame-ancestors": ["'none'"],
      },
    },
  },
}
const SIGNED_IN: RouteRule = { appMiddleware: { auth: true }, appLayout: "dashboard" }
const VENDOR_CROSS_ORIGIN: RouteRule = {
  headers: {
    "access-control-allow-origin": "*",
    "cross-origin-resource-policy": "cross-origin",
    "cache-control": "public, max-age=31536000, immutable",
  },
  security: { headers: { crossOriginResourcePolicy: "cross-origin" } },
}

export default defineNuxtConfig({
  modules: ["@nuxt/icon", "@nuxtjs/color-mode", "@vueuse/nuxt", "vite-hub/nuxt", "vite-doctor/nuxt", "nuxt-security"],

  vitehub: {
    ...VITEHUB[host],
    publicUrl: process.env.DROP_PUBLIC_URL || undefined,
    trustProxy: true,
    ...(!databaseOnlyHealth && { health: { route: healthRoute } }),
    sameOriginWrites: { exclude: ["/mcp", "/share"] },
    observability: { browserErrors: true },
    seo: { sitemap: { pages: false }, robots: { disallow: ROBOTS_DISALLOW } },
    auth: true,
    webPush: true,
    compress: true,
    comments: { overlay: { presence: false } },
    console: { authorize: fileURLToPath(new URL("./server/console-authorize.ts", import.meta.url)) },
    env: {
      server: {
        auth: {
          github: {
            clientId: env({ secret: true, optional: true, source: env.source("GITHUB_CLIENT_ID") }),
            clientSecret: env({ secret: true, optional: true, source: env.source("GITHUB_CLIENT_SECRET") }),
          },
          secret: env({ secret: true, source: env.source("BETTER_AUTH_SECRET") }),
        },
        drop: {
          mode: env.enum(["personal", "team"], { source: env.source("DROP_MODE"), default: "personal" }),
          publicLinks: env.boolean({ source: env.source("DROP_PUBLIC_LINKS"), default: true }),
          publicLinkDays: env({ source: env.source("DROP_PUBLIC_LINK_DAYS"), default: "" }),
          members: env({ secret: true, optional: true, source: env.source("VITEHUB_MEMBERS", { canonical: false }) }),
          authProxy: env.boolean({ source: env.source("DROP_AUTH_PROXY"), default: false }),
          authProxyCookie: env({ source: env.source("DROP_AUTH_PROXY_COOKIE"), default: "" }),
          testSignin: env.boolean({ source: env.source("DROP_TEST_SIGNIN"), default: false }),
          shareApproval: env.boolean({ source: env.source("DROP_SHARE_APPROVAL"), default: false }),
          abuseEmail: env({ source: env.source("DROP_ABUSE_EMAIL"), default: "" }),
          homeLinkLabel: env({ source: env.source("DROP_HOME_LINK_LABEL"), default: "" }),
          homeLinkUrl: env({ source: env.source("DROP_HOME_LINK_URL"), default: "" }),
          expiryDays: env.number({ source: env.source("DROP_EXPIRY_DAYS"), default: DEFAULT_EXPIRY_DAYS }),
          customExpiry: env.boolean({ source: env.source("DROP_CUSTOM_EXPIRY"), default: true }),
          contentOrigin: env({ source: env.source("DROP_CONTENT_ORIGIN"), default: "" }),
          connections: env({ secret: true, optional: true, source: env.source("DROP_CONNECTIONS") }),
          githubReview: {
            clientId: env({
              secret: true,
              optional: true,
              source: env.source("VITEHUB_GITHUB_CLIENT_ID", { canonical: false }),
            }),
            clientSecret: env({
              secret: true,
              optional: true,
              source: env.source("VITEHUB_GITHUB_CLIENT_SECRET", { canonical: false }),
            }),
          },
          quotas: {
            enabled: env.boolean({ source: env.source("DROP_QUOTAS"), default: false }),
            plan: env.enum(PLANS, { source: env.source("DROP_DEFAULT_PLAN"), default: "free" }),
            multipart: env.boolean({ source: env.source("DROP_APP_MULTIPART"), default: false }),
            appBytes: env.number({ source: env.source("DROP_MAX_APP_BYTES"), default: MAX_APP_BYTES }),
            appFiles: env.number({ source: env.source("DROP_MAX_APP_FILES"), default: MAX_APP_FILES }),
            proDrops: env.number({ optional: true, source: env.source("DROP_PRO_DROPS") }),
            proBytes: env.number({ source: env.source("DROP_PRO_BYTES"), default: DEFAULT_PRO_LIMITS.bytes }),
            proWrites: env.number({ source: env.source("DROP_PRO_WRITES"), default: DEFAULT_PRO_LIMITS.writes }),
            freeKept: env.number({ source: env.source("DROP_FREE_KEPT"), default: DEFAULT_FREE_KEPT }),
          },
          teams: env.boolean({ source: env.source("DROP_TEAMS"), default: false }),
          usageCounts: env.boolean({ source: env.source("DROP_USAGE_COUNTS"), default: true }),
          commentFieldScope: env({ source: env.source("DROP_COMMENT_FIELD_SCOPE"), default: "" }),
          webhookHosts: env({ source: env.source("DROP_WEBHOOK_HOSTS"), default: "" }),
          billing: {
            stripeSecretKey: env({ secret: true, optional: true, source: env.source("STRIPE_SECRET_KEY") }),
            stripeWebhookSecret: env({ secret: true, optional: true, source: env.source("STRIPE_WEBHOOK_SECRET") }),
            priceId: env({ source: env.source("STRIPE_TEAM_PRICE_ID"), default: "" }),
            annualPriceId: env({ source: env.source("STRIPE_TEAM_ANNUAL_PRICE_ID"), default: "" }),
            freeMembers: env.number({
              source: env.source("DROP_FREE_TEAM_MEMBERS"),
              default: DEFAULT_FREE_TEAM_MEMBERS,
            }),
            managedPayments: env.boolean({ source: env.source("STRIPE_MANAGED_PAYMENTS"), default: true }),
          },
        },
      },
    },
  },

  $development: {
    vitehub: { blob: { driver: "fs" } },
  },

  css: [
    "@fontsource-variable/geist",
    "@fontsource-variable/geist-mono",
    "@fontsource/instrument-serif/latin-400-italic.css",
    "~/assets/css/main.css",
    "#shared/copy-icon.css",
  ],
  vite: {
    plugins: [tailwindcss(), webhookHosts || host === "vps" ? webhookPlugin : false],
    resolve: {
      alias: {
        "./typeset.css?raw": fileURLToPath(new URL("./shared/typeset.css", import.meta.url)) + "?inline",
        "./document-shell.css?raw": fileURLToPath(new URL("./shared/document-shell.css", import.meta.url)) + "?inline",
      },
    },
  },
  devtools: false,
  compatibilityDate: "2026-07-17",

  runtimeConfig: {
    release,
    deployment: { host },
    seoIndex: false,
    clientIpHeader: CLIENT_IP_HEADERS[host] ?? "",
    viewerIpHeader: VIEWER_IP_HEADERS[host] ?? "",
    public: { realtime: liveEditing, version, releaseTitle, everyplaceOrigin: "https://everyplace.dev" },
  },

  security: {
    rateLimiter: false,
    requestSizeLimiter: false,
    xssValidator: false,
    corsHandler: false,
    allowedMethodsRestricter: false,
    removeLoggers: false,
    sri: false,
    headers: {
      crossOriginOpenerPolicy: false,
      crossOriginEmbedderPolicy: false,
      xFrameOptions: false,
      referrerPolicy: "strict-origin-when-cross-origin",
      strictTransportSecurity: { maxAge: 31536000, includeSubdomains: false },
      permissionsPolicy: {
        camera: [],
        microphone: ["self"],
        geolocation: [],
        payment: [],
        usb: [],
        serial: [],
        hid: [],
        "display-capture": ["self"],
        fullscreen: false,
      },
      contentSecurityPolicy: {
        "base-uri": ["'none'"],
        "object-src": ["'none'"],
        "frame-ancestors": ["'none'"],
        "form-action": ["'self'"],
        "script-src": ["'self'", "'strict-dynamic'", "'nonce-{{nonce}}'"],
        "script-src-attr": ["'none'"],
        "style-src": ["'self'", "https:", "'unsafe-inline'"],
        "img-src": ["'self'", "https:", "data:", "blob:"],
        "font-src": ["'self'", "https:", "data:"],
        "upgrade-insecure-requests": false,
      },
    },
  },

  routeRules: {
    ...Object.fromEntries(DROP_PAGE_ROUTES.map((route) => [route, DROP_PAGE])),
    "/drops/**": { ...DROP_PAGE, ...SIGNED_IN },
    "/inbox": { ...DROP_PAGE, ...SIGNED_IN },
    "/agents": SIGNED_IN,
    "/teams/**": SIGNED_IN,
    "/skills/**": SIGNED_IN,
    "/admin/**": SIGNED_IN,
    "/signin": { headers: { "cache-control": "private, no-store" } },
    "/docs/**": { appLayout: "docs" },
    "/terms": { appLayout: "docs" },
    "/acceptable-use": { appLayout: "docs" },
    "/abuse": { appLayout: "docs" },
    "/pricing": { appLayout: "docs" },
    "/drop-mentions.tgz": { headers: { "cache-control": "public, no-cache" } },
    "/vendor/modern-screenshot/**": VENDOR_CROSS_ORIGIN,
    "/vendor/fonts/geist/**": VENDOR_CROSS_ORIGIN,
    "/vendor/fonts/geist-mono/**": VENDOR_CROSS_ORIGIN,
  },

  features: { inlineStyles: false },

  experimental: {
    parallelBuild: false,
    typescriptPlugin: true,
    checkOutdatedBuildInterval: 15 * 60_000,
  },

  vue: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("media-") } },

  typescript: {
    strict: true,
    typeCheck: false,
    tsConfig: {
      compilerOptions: {
        noUncheckedIndexedAccess: true,
        noImplicitOverride: true,
        noFallthroughCasesInSwitch: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
      },
    },
  },

  app: {
    buildAssetsDir: "/_drop-ui/",
    head: {
      viewport: "width=device-width, initial-scale=1, interactive-widget=resizes-content",
      htmlAttrs: { lang: "en" },
      meta: [{ name: DROP_PAGE_META, content: "" }],
      link: [
        { rel: "icon", href: "/favicon.ico", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
        { rel: "icon", href: "/favicon.svg", type: "image/svg+xml", sizes: "any" },
        { rel: "icon", href: "/icon.png", type: "image/png", sizes: "512x512" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
        { rel: "manifest", href: "/manifest.webmanifest" },
      ],
    },
  },

  colorMode: { disableTransition: true, classSuffix: "" },

  icon: {
    mode: "svg",
    provider: "none",
    clientBundle: {
      scan: { globInclude: ["**/*.{vue,md}", "app.config.ts", "app/**/*.ts", "shared/**/*.ts"] },
    },
  },

  nitro: {
    ...(host === "cloudflare" && {
      rolldownConfig: {
        output: {
          codeSplitting: { minSize: 32_000 },
          minify: { codegen: { removeWhitespace: false }, mangle: { keepNames: true } },
        },
      },
    }),
    ...(databaseOnlyHealth && {
      handlers: [
        {
          route: healthRoute,
          method: "GET",
          handler: fileURLToPath(new URL("./server/handlers/database-health.ts", import.meta.url)),
        },
      ],
    }),
    $development: { kv: { cache: { driver: "memory" } } },
    $prerender: { kv: { cache: { driver: "memory" } } },
    modules: [
      evlog(evlogOptions(release)),
      function registerUploadError({ options }) {
        options.errorHandler = [uploadErrorHandler, ...[options.errorHandler ?? []].flat()]
      },
      legacyViteHubRoutes,
      serverAppRuntime,
    ],
    cloudflare: {
      wrangler: {
        name: cloudflareTemplate.name,
        assets: { run_worker_first: ["/__drop/*"] },
        observability: { enabled: true, head_sampling_rate: 0.1, logs: { enabled: true, invocation_logs: false } },
        placement:
          process.env.CLOUDFLARE_D1_DATABASE_ID === HOSTED_D1 ? { region: "gcp:europe-west8" } : { mode: "smart" },
      },
    },
    publicAssets: [
      { baseURL: "/", dir: mentionPackage },
      { baseURL: "/vendor/pdfjs/wasm", dir: "node_modules/pdfjs-dist/wasm", maxAge: 60 * 60 * 24 * 365 },
      { baseURL: "/vendor/medium-zoom", dir: "node_modules/medium-zoom/dist", maxAge: 60 * 60 * 24 * 365 },
      { baseURL: "/vendor/modern-screenshot", dir: "node_modules/modern-screenshot/dist", maxAge: 60 * 60 * 24 * 365 },
      {
        baseURL: "/vendor/fonts/geist",
        dir: "node_modules/@fontsource-variable/geist/files",
        maxAge: 60 * 60 * 24 * 365,
      },
      {
        baseURL: "/vendor/fonts/geist-mono",
        dir: "node_modules/@fontsource-variable/geist-mono/files",
        maxAge: 60 * 60 * 24 * 365,
      },
    ],
  },

  hooks: {
    "build:manifest"(manifest) {
      const dashboard = (manifest["layouts/dashboard.vue"] ??= { file: "" })
      const workspace = new Set(dashboard.dynamicImports)
      const dialogs = new Set([
        "components/SearchPalette.vue",
        "components/SiteModal.vue",
        "components/FolderModal.vue",
        "components/MoveModal.vue",
        "components/ReleaseModal.vue",
      ])
      workspace.add("components/SearchPalette.vue")
      for (const chunk of Object.values(manifest)) {
        if (!chunk.isEntry || !chunk.dynamicImports) continue
        chunk.dynamicImports = chunk.dynamicImports.filter((id) => {
          if (id === "layouts/dashboard.vue" || id === "layouts/docs.vue") return false
          if (manifest[id]?.name === "dashboard" || manifest[id]?.name === "docs") return false
          if (!dialogs.has(id)) return true
          workspace.add(id)
          return false
        })
      }
      dashboard.dynamicImports = [...workspace]
    },
    "nitro:config": function (config) {
      config.errorHandler = [contentErrorHandler, ...[config.errorHandler ?? []].flat()]
    },
    "nitro:build:before": async (nitro) => {
      if (!nitro.options.dev) await packMentions(mentionPackage)
      nitro.hooks.hook("compiled", () => {
        const modules = join(nitro.options.output.serverDir, "node_modules")
        if (!existsSync(modules)) return
        cpSync(join(dirname(realpathSync("node_modules/mdream")), "@mdream"), join(modules, "@mdream"), {
          recursive: true,
          dereference: true,
        })
      })
    },
  },
})
