import { adoptSqliteLedger } from "../../scripts/adopt-sqlite-ledger.mjs"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { DatabaseSync } from "node:sqlite"
import { test } from "vite-plus/test"
import { drizzle } from "drizzle-orm/sqlite-proxy"
import { migrate } from "drizzle-orm/sqlite-proxy/migrator"
import { migrations as dropMigrations } from "../../scripts/migrations.mjs"

const { drops, inboxMessages } = await import("../../server/databases/default/index.ts")
const require = createRequire(import.meta.resolve("vite-hub"))
const { createDbCliContributor } = await import(pathToFileURL(require.resolve("@vite-hub/database/cli")))
const root = fileURLToPath(new URL("../../", import.meta.url))

// What a Docker image on D1 runs when it starts: ViteHub's migrator for D1 over HTTP, on Wrangler's ledger.
async function migrateD1(database) {
  const contributor = createDbCliContributor({}, async () => ({
    rootDir: root,
    databaseNames: ["default"],
    databases: {
      default: {
        name: "default",
        dialect: "sqlite",
        migrationsDir: "server/databases/default/migrations",
        cloudflare: { http: true, databaseId: "test-database" },
      },
    },
  }))
  const migrate = contributor.namespaces[0].features.find((feature) => feature.name === "migrate")
  const previousFetch = globalThis.fetch
  let stderr = ""
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://api.cloudflare.com/client/v4/accounts/test-account/d1/database/test-database/query")
    const { sql, params } = JSON.parse(options.body)
    let results = []
    if (sql.startsWith("SELECT")) results = database.prepare(sql).all(...(params ?? []))
    else database.exec(`BEGIN; ${sql}; COMMIT;`)
    return Response.json({ success: true, result: [{ success: true, results }] })
  }
  try {
    const context = {
      rootDir: root,
      env: { CLOUDFLARE_ACCOUNT_ID: "test-account", CLOUDFLARE_API_TOKEN: "test-token" },
      stdout: { write() {} },
      stderr: {
        write(value) {
          stderr += value
        },
      },
      spawn() {
        assert.fail("D1 HTTP migrations must not start Drizzle Kit")
      },
    }
    assert.equal(await migrate.run(["--allow-data-loss"], context), 0, stderr)
  } finally {
    globalThis.fetch = previousFetch
  }
}

function drizzleOn(database) {
  const run = (query, params, rowMode) => {
    const statement = database.prepare(query)
    if (!statement.columns().length) return statement.run(...params)
    statement.setReturnArrays(rowMode !== "object")
    return statement.all(...params)
  }
  return drizzle({
    get: async (query, params, rowMode) => run(query, params, rowMode)[0],
    all: async (query, params, rowMode) => run(query, params, rowMode),
    run: async (query, params) => run(query, params),
  })
}

const ledger = (database) =>
  database.prepare("SELECT name FROM sqlite_master WHERE name = 'd1_migrations'").get()
    ? database
        .prepare("SELECT name FROM d1_migrations ORDER BY id")
        .all()
        .map((row) => row.name)
    : []

test("the Auth migration clears cached admin grants and keeps members", () => {
  const migration = dropMigrations().find(({ name }) => name === "0059_auth_roles.sql")
  const database = new DatabaseSync(":memory:")
  try {
    database.exec(
      "CREATE TABLE user (id TEXT, role TEXT); INSERT INTO user VALUES ('old', 'admin'), ('other', 'member')",
    )
    database.exec(migration.sql)
    const users = database.prepare("SELECT id, role FROM user ORDER BY id").all()
    assert.deepEqual(
      users.map(({ id, role }) => [id, role]),
      [
        ["old", "member"],
        ["other", "member"],
      ],
    )
  } finally {
    database.close()
  }
})

test("the task answer migration removes only task answers from an existing database", () => {
  const migration = dropMigrations().find(({ name }) => name === "0037_drop_task_answers.sql")
  assert.ok(migration)
  const database = new DatabaseSync(":memory:")
  try {
    database.exec(`
      CREATE TABLE drop_answers (
        link TEXT NOT NULL, question TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
        first_choice TEXT NOT NULL, first_correct INTEGER, choice TEXT NOT NULL, correct INTEGER,
        attempts INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        picked_label TEXT, PRIMARY KEY (link, question, user_id)
      );
    `)
    const seed = database.prepare(`
      INSERT INTO drop_answers (link, question, user_id, kind, first_choice, choice, attempts, created_at, updated_at)
      VALUES ('doc', ?, 'reader', ?, '["1"]', '["1"]', 1, 1, 2)
    `)
    for (const kind of ["task", "poll", "question", "recall"]) seed.run(kind, kind)
    const answers = () => database.prepare("SELECT * FROM drop_answers ORDER BY question").all()
    const retained = answers().filter(({ kind }) => kind !== "task")
    database.exec(migration.sql)
    assert.deepEqual(answers(), retained)
  } finally {
    database.close()
  }
})

test.each(["fresh database", "existing Wrangler ledger", "ledger with pins"])(
  "D1 migrations on a %s run only once",
  async (scenario) => {
    const database = new DatabaseSync(":memory:")
    const entries = dropMigrations()
    const pinsMigration = "0016_drop_pins.sql"
    const cascadeMigration = "0018_drop_pin_user_cascade.sql"
    // Indexes tables 0017_comment_sends creates, so no ledger here has it yet.
    const liveKeyMigration = "0020_comment_sends_live_key.sql"
    // Reads drops.session_publisher_id, which 0017_comment_sends adds.
    const sessionsMigration = "0071_drop_agent_sessions.sql"
    const sessionTriggerMigration = "0072_page_actions_and_start.sql"
    const pendingStartMigration = "0078_agent_pending_start_per_owner.sql"
    // Drops the tables 0071 and 0072 create, so a ledger without them predates it too.
    const sessionsGoneMigration = "0082_drop_agent_sessions_and_feed.sql"
    const applied =
      scenario === "fresh database"
        ? []
        : entries.filter(
            ({ name }) =>
              name !== cascadeMigration &&
              name !== liveKeyMigration &&
              name !== sessionsMigration &&
              name !== sessionTriggerMigration &&
              name !== pendingStartMigration &&
              name !== sessionsGoneMigration &&
              name !== (scenario === "ledger with pins" ? "0017_comment_sends.sql" : pinsMigration),
          )
    const expected = entries.filter((entry) => !applied.includes(entry))
    try {
      if (applied.length) {
        database.exec(
          "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
        )
        for (const { name, sql } of applied) {
          database.exec(sql)
          database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name)
        }
        database.exec(`
        INSERT INTO user (id, name, email) VALUES ('owner', 'Owner', 'owner@example.com');
        INSERT INTO user (id, name, email) VALUES ('reader', 'Reader', 'reader@example.com');
        INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('doc', 'owner', 'markdown', 'Existing doc', 'doc.md', 'browser', 'Owner', 1, 1);
      `)
        if (scenario === "ledger with pins") {
          database.exec(`
          INSERT INTO drop_pins (user_id, drop_id, at) VALUES ('reader', 'doc', 42), ('former-reader', 'doc', 43);
        `)
        } else {
          assert.throws(() => database.prepare("SELECT at FROM drop_pins"), /no such table/)
        }
      }
      await migrateD1(database)
      assert.deepEqual(
        ledger(database),
        [...applied, ...expected].map((migration) => migration.name),
      )
      assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE name = 'drops'").get())
      database.exec(
        "INSERT INTO ui_usage (day, release, kind, mode, control, via, count) VALUES ('2026-11-27', '0.1.0', 'markdown', 'browse', 'zen', 'click', 1) ON CONFLICT DO UPDATE SET count = count + excluded.count",
      )
      database.exec(
        "INSERT INTO ui_usage (day, release, kind, mode, control, via, count) VALUES ('2026-11-27', '0.1.0', 'markdown', 'browse', 'zen', 'click', 2) ON CONFLICT DO UPDATE SET count = count + excluded.count",
      )
      assert.equal(database.prepare("SELECT count FROM ui_usage").get().count, 3)
      if (applied.length) {
        if (scenario !== "ledger with pins") {
          database.exec("INSERT INTO drop_pins (user_id, drop_id, at) VALUES ('reader', 'doc', 42)")
        }
        const lookup = database.prepare(`
        SELECT drops.title, drops.draft_image, drop_pins.at
        FROM drop_pins JOIN drops ON drops.id = drop_pins.drop_id WHERE drop_pins.user_id = ?
      `)
        assert.deepEqual({ ...lookup.get("reader") }, { title: "Existing doc", draft_image: 0, at: 42 })
        assert.equal(lookup.get("former-reader"), undefined)
        database.exec("DELETE FROM user WHERE id = 'reader'")
        assert.equal(lookup.get("reader"), undefined)
        assert.ok(database.prepare("SELECT 1 FROM drops WHERE id = 'doc'").get())
      }
      await migrateD1(database)
      assert.equal(ledger(database).length, entries.length)
    } finally {
      database.close()
    }
  },
)

test("a database Drizzle Kit 0.x migrated to any point upgrades its ledger and runs only the rest", async () => {
  const directory = new URL("../../server/databases/default/migrations/", import.meta.url)
  // In folder order, as Drizzle applies them. Rows 0.x wrote carry the hash of the SQL file and its journal time, in
  // milliseconds within the folder's second, and no name.
  const folders = dropMigrations().sort((a, b) => (a.tag < b.tag ? -1 : 1))
  const hash = (sql) => createHash("sha256").update(sql).digest("hex")
  const journal = JSON.parse(readFileSync(new URL("./fixtures/legacy-journal.json", import.meta.url), "utf8")).entries
  const legacy = folders.flatMap((migration) => {
    const entry = journal.find((item) => migration.tag.endsWith(`_${item.tag}`))
    return entry ? [{ ...migration, when: entry.when }] : []
  })
  for (let applied = 0; applied <= legacy.length; applied++) {
    const database = new DatabaseSync(":memory:")
    try {
      database.exec("PRAGMA foreign_keys = ON")
      database.exec(
        "CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)",
      )
      legacy.slice(0, applied).forEach((migration) => {
        database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
        database
          .prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)")
          .run(hash(migration.sql), migration.when)
      })
      // This shipped variant survives timestamp-based upgrades even though its SQL was later replaced with SELECT 1.
      if (applied === legacy.length) {
        const historical = readFileSync(new URL("./fixtures/0004_comment_suggestions.sql", import.meta.url), "utf8")
        assert.equal(hash(historical), "3e6aa3ac60516bdd27edd10c4de906ced19bdbb289c2a2c247a8e7d35a5be083")
        database
          .prepare("UPDATE __drizzle_migrations SET hash = ? WHERE created_at = ?")
          .run(hash(historical), 1793445000000)
        adoptSqliteLedger(database)
        adoptSqliteLedger(database)
      }
      const db = drizzleOn(database)
      await migrate(db, async (statements) => database.exec(`BEGIN; ${statements.join(";\n")}; COMMIT;`), {
        migrationsFolder: fileURLToPath(directory),
      })
      const ledger = database.prepare("SELECT name FROM __drizzle_migrations ORDER BY id").all()
      assert.deepEqual(
        ledger.map((row) => row.name),
        folders.map((migration) => migration.tag),
        `after ${applied} applied`,
      )
      assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE name = 'vitehub_comment_threads'").get())
      assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), [])
      assert.deepEqual(database.prepare("SELECT id, draft_image FROM drops LIMIT 1").all(), [])
    } finally {
      database.close()
    }
  }
}, 20_000)

// Columns that 0098 took out of the schema. They stay in the database until a later migration drops them.
const unusedColumns = {
  drops: ["agent_project", "public_until"],
  inbox_messages: ["access_role", "access_state"],
}

test("Drizzle snapshot heads include all migrated columns of their registered tables", () => {
  const directory = new URL("../../server/databases/default/migrations/", import.meta.url)
  const migrations = dropMigrations()
  const snapshots = migrations.map(({ tag }) =>
    JSON.parse(readFileSync(new URL(`${tag}/snapshot.json`, directory), "utf8")),
  )
  const parents = new Set(snapshots.flatMap((snapshot) => snapshot.prevIds))
  const ddl = snapshots.filter((snapshot) => !parents.has(snapshot.id)).flatMap((snapshot) => snapshot.ddl)
  const tables = new Set(ddl.filter((entity) => entity.entityType === "tables").map((table) => table.name))
  assert.ok(tables.size > 0)
  const database = new DatabaseSync(":memory:")
  try {
    for (const migration of migrations) database.exec(migration.sql)
    for (const table of tables) {
      const columns = database.prepare("SELECT name FROM pragma_table_info(?) ORDER BY name").all(table)
      const expected = ddl.filter((entity) => entity.entityType === "columns" && entity.table === table)
      assert.deepEqual(
        columns.map((column) => column.name),
        [...new Set([...expected.map((column) => column.name), ...(unusedColumns[table] ?? [])])].sort(),
        table,
      )
    }
  } finally {
    database.close()
  }
})

const authorColumns = ["user_id", "owner_id", "author_id", "created_by", "agent"]
const blankAuthorAllowed = {
  "20261203095226_drop_pick_messages": "applied in production on 2026-12-03, fixed by hand",
}

// The values `INSERT INTO t (cols) SELECT values FROM other` copies, split at the top-level commas.
function copiedValues(sql, start) {
  const values = []
  let valueStart = start
  let depth = 0
  let quote = null
  for (let i = start; i < sql.length; i++) {
    const char = sql[i]
    if (quote) quote = char === quote ? null : quote
    else if ("'`\"".includes(char)) quote = char
    else if (char === "[") quote = "]"
    else if (char === "(") depth++
    else if (char === ")") depth--
    else if (depth === 0 && char === ",") {
      values.push(sql.slice(valueStart, i).trim())
      valueStart = i + 1
    } else if (depth === 0 && /^\sfrom\s/i.test(sql.slice(i, i + 6)))
      return [...values, sql.slice(valueStart, i).trim()]
  }
  return []
}

function blankAuthorCopies({ tag, sql }) {
  if (Object.hasOwn(blankAuthorAllowed, tag)) return []

  const copy = /\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|\w+)\s*\(([^)]*)\)\s*SELECT\s/gi
  const tokens = /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|(--[^\r\n]*|\/\*[\s\S]*?\*\/)/g
  const uncommented = sql.replace(tokens, (token, comment) => (comment ? " " : token))
  const unquote = (identifier) => identifier.trim().replace(/^[`"[]|[`"\]]$/g, "")
  const blank = []
  for (const match of uncommented.matchAll(copy)) {
    const [, table, list] = match
    const columns = list.split(",").map((column) => unquote(column).toLowerCase())
    const values = copiedValues(uncommented, match.index + match[0].length)
    for (const column of authorColumns) {
      if (values[columns.indexOf(column)]?.toUpperCase() === "NULL")
        blank.push(`${tag}: ${unquote(table)}.${column} gets a literal NULL. Carry the source row's author instead.`)
    }
  }
  return blank
}

test.each([
  'INSERT INTO "copied" (user_id, agent) SELECT NULL, NULL FROM source;',
  "INSERT INTO copied (USER_ID, AGENT) SELECT NULL, NULL FROM source;",
  "INSERT INTO copied (user_id, agent) SELECT NULL /* member */, NULL -- agent\nFROM source;",
])("the migration author guard detects null authors in %s", (sql) => {
  assert.deepEqual(blankAuthorCopies({ tag: "fixture", sql }), [
    "fixture: copied.user_id gets a literal NULL. Carry the source row's author instead.",
    "fixture: copied.agent gets a literal NULL. Carry the source row's author instead.",
  ])
})

test("the migration author guard ignores commented-out SQL and preserves quoted text", () => {
  const sql = `-- INSERT INTO copied (user_id, agent) SELECT NULL, NULL FROM source;
INSERT INTO copied (note, user_id, agent) SELECT 'a -- comment', user_id, agent FROM source;
INSERT INTO copied (note, user_id, agent) SELECT 'a /* comment */', NULL, agent FROM source;`
  assert.deepEqual(blankAuthorCopies({ tag: "fixture", sql }), [
    "fixture: copied.user_id gets a literal NULL. Carry the source row's author instead.",
  ])
})

test("a migration that copies rows into a table carries each row's author, never a literal NULL", () => {
  assert.deepEqual(dropMigrations().flatMap(blankAuthorCopies), [])
})

test.each(["cleared", "rewritten"])("a legacy note stays anonymous when its answer was %s", (change) => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const copyNotes = all.findIndex(({ name }) => name === "0033_drop_pick_messages.sql")
  const backfillAuthors = all.findIndex(({ name }) => name === "0035_drop_pick_message_authors.sql")
  assert.ok(copyNotes > 0 && backfillAuthors > copyNotes)
  try {
    for (const { sql } of all.slice(0, copyNotes)) database.exec(sql)
    database.exec(`
      INSERT INTO user (id, name, email) VALUES ('alice', 'Alice', 'alice@example.com'), ('bob', 'Bob', 'bob@example.com');
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('doc', 'alice', 'markdown', 'Doc', 'doc.md', 'browser', 'Alice', 1, 1);
      INSERT INTO drop_picks (drop_id, question_id, user_id, choices, text, question, version, at)
        VALUES ('doc', 'layout', 'alice', '[]', 'Keep the rows', 'Which layout?', 1, 5);
    `)
    for (const { sql } of all.slice(copyNotes, backfillAuthors)) database.exec(sql)
    if (change === "cleared") {
      database.exec(`
        DELETE FROM drop_picks WHERE drop_id = 'doc' AND question_id = 'layout' AND voter = 'alice';
        INSERT INTO drop_picks (drop_id, question_id, voter, user_id, choices, question, version, at)
          VALUES ('doc', 'layout', 'bob', 'bob', '[0]', 'Which layout?', 1, 6);
      `)
    } else {
      database.exec(`
        UPDATE drop_picks SET text = 'Use tabs instead', at = 6
        WHERE drop_id = 'doc' AND question_id = 'layout' AND voter = 'alice';
      `)
    }
    for (const { sql } of all.slice(backfillAuthors)) database.exec(sql)
    const notes = database.prepare("SELECT body, user_id FROM drop_pick_messages WHERE drop_id = 'doc'").all()
    assert.deepEqual(
      notes.map((note) => ({ ...note })),
      [{ body: "Keep the rows", user_id: null }],
    )
  } finally {
    database.close()
  }
})

test("a D1 that recorded every earlier migration gets Send's tables, and a member's sends are found by them", async () => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const send = all.find((migration) => migration.name === "0017_comment_sends.sql")
  const liveKey = all.find((migration) => migration.name === "0020_comment_sends_live_key.sql")
  const sessions = all.find((migration) => migration.name === "0071_drop_agent_sessions.sql")
  const sessionsGone = all.find((migration) => migration.name === "0082_drop_agent_sessions_and_feed.sql")
  assert.ok(send, "0017_comment_sends is a migration")
  assert.ok(liveKey, "0020_comment_sends_live_key is a migration")
  try {
    // Production's D1 before this change: every other migration applied and in Wrangler's ledger, except the later
    // ones that index Send's tables and read its column.
    database.exec(
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    )
    for (const migration of all.filter((item) => ![send, liveKey, sessions, sessionsGone].includes(item))) {
      database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(migration.name)
    }
    const before = ledger(database)
    await migrateD1(database)
    assert.deepEqual(ledger(database), [...before, ...[send, liveKey, sessions, sessionsGone].map(({ name }) => name)])
    // The columns ViteHub reads and writes: a send's endpoint and agent thread, a code's thread, and who owns or
    // disabled an endpoint.
    const columns = (table) =>
      database
        .prepare("SELECT name FROM pragma_table_info(?)")
        .all(table)
        .map((row) => row.name)
    for (const [table, names] of [
      ["drops", ["session_publisher_id"]],
      ["vitehub_comment_sends", ["endpoint", "thread"]],
      ["vitehub_webhook_pairings", ["address"]],
      ["vitehub_webhook_endpoints", ["owner_name", "owner_email", "disabled_by", "address"]],
    ])
      for (const name of names) assert.ok(columns(table).includes(name), `${table}.${name}`)

    const insert = database.prepare(
      "INSERT INTO vitehub_comment_sends (id, member, subject_kind, subject_id, page, threads, key, state, sender, created_at, updated_at) VALUES (?, ?, 'drop', 'd1', '/d/d1', '[]', ?, ?, '{}', ?, ?)",
    )
    insert.run("send_a", "ana", "k", "sent", 1, 1)
    insert.run("send_b", "ana", "k2", "done", 2, 2)
    insert.run("send_c", "bob", "k3", "sent", 3, 3)
    // One send per key is live; a failed one leaves its key free for the retry.
    assert.throws(() => insert.run("send_d", "ana", "k", "working", 4, 4), /UNIQUE/)
    insert.run("send_e", "ana", "k", "failed", 5, 5)
    insert.run("send_f", "ana", "k", "failed", 6, 6)
    // Webhooks keeps one endpoint per member and address, and the pairing codes beside them.
    const endpoint = database.prepare(
      "INSERT INTO vitehub_webhook_endpoints (id, owner, address, name, kind, created_at, updated_at) VALUES (?, 'ana', ?, 'T3 Code thread', 'url', 1, 1)",
    )
    endpoint.run("e1", "")
    endpoint.run("e2", "claude:thread-a")
    assert.throws(() => endpoint.run("e3", "claude:thread-a"))
    assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE name = 'vitehub_webhook_pairings'").get())
    assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE name = 'vitehub_webhook_deliveries'").get())
    await migrateD1(database)
    assert.deepEqual(ledger(database), [...before, ...[send, liveKey, sessions, sessionsGone].map(({ name }) => name)])
  } finally {
    database.close()
  }
})

test("sends that an older release made twice yield to one live send before the live key index", async () => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const liveKey = all.find((migration) => migration.name === "0020_comment_sends_live_key.sql")
  assert.ok(liveKey, "0020_comment_sends_live_key is a migration")
  try {
    database.exec(
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    )
    for (const migration of all.filter((item) => item !== liveKey)) {
      database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(migration.name)
    }
    // Two tabs pressed Send on the same comments before either send was stored.
    const insert = database.prepare(
      "INSERT INTO vitehub_comment_sends (id, member, subject_kind, subject_id, page, threads, key, state, sender, created_at, updated_at) VALUES (?, 'ana', 'drop', 'd1', '/d/d1', '[]', ?, ?, '{}', ?, ?)",
    )
    insert.run("a_pending", "k", "pending", 1, 1)
    insert.run("a_done", "k", "done", 3, 3)
    insert.run("a_sent", "k", "sent", 2, 2)
    insert.run("b_first", "k2", "sent", 1, 1)
    insert.run("b_second", "k2", "sent", 2, 2)
    insert.run("b_failed", "k2", "failed", 0, 0)
    insert.run("c_only", "k3", "working", 1, 1)
    await migrateD1(database)
    const states = Object.fromEntries(
      database
        .prepare("SELECT id, state FROM vitehub_comment_sends ORDER BY id")
        .all()
        .map((row) => [row.id, row.state]),
    )
    assert.deepEqual(states, {
      a_done: "done",
      a_pending: "failed",
      a_sent: "failed",
      b_failed: "failed",
      b_first: "sent",
      b_second: "failed",
      c_only: "working",
    })
    assert.match(
      database.prepare("SELECT error FROM vitehub_comment_sends WHERE id = 'b_second'").get().error,
      /sent twice/,
    )
    assert.ok(database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'vitehub_comment_sends_live_key'").get())
  } finally {
    database.close()
  }
})

test("questions saved before poll ids take their index as id, so their answers stay on them", async () => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const firstPending = all.findIndex((migration) => migration.name === "0027_drop_pick_question_id.sql")
  assert.ok(firstPending > 0)
  const pending = all.slice(firstPending).map((migration) => migration.name)
  assert.equal(pending[1], "0028_drop_pick_poll_ids.sql")
  try {
    database.exec(
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    )
    for (const migration of all.slice(0, firstPending)) {
      database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(migration.name)
    }
    // A drop as #339 stored it: two questions with no id, the first answered under question_index 0.
    const option = (title) => ({ title })
    const questions = [
      { question: "Which layout?", options: [option("Tabs"), option("Rows")] },
      { question: "Which colour?", options: [option("Blue"), option("Amber")], multiple: true },
    ]
    database.exec(`
      INSERT INTO user (id, name, email) VALUES ('owner', 'Owner', 'owner@example.com');
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('doc', 'owner', 'markdown', 'Doc', 'doc.md', 'agent', 'Agent', 1, 1);
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('plain', 'owner', 'markdown', 'Plain', 'plain.md', 'agent', 'Agent', 1, 1);
    `)
    database.prepare("UPDATE drops SET decisions = ? WHERE id = 'doc'").run(JSON.stringify(questions))
    database
      .prepare(
        "INSERT INTO drop_picks (drop_id, question_index, user_id, choices, text, question, version, at) VALUES ('doc', 0, 'owner', ?, 'Keep the rows', 'Which layout?', 1, 5)",
      )
      .run(JSON.stringify([{ option: 1, title: "Rows" }]))
    const before = ledger(database)
    await migrateD1(database)
    assert.deepEqual(ledger(database), [...before, ...pending])

    const { decisions } = database.prepare("SELECT decisions FROM drops WHERE id = 'doc'").get()
    assert.deepEqual(
      JSON.parse(decisions),
      questions.map((question, index) => ({ ...question, id: String(index) })),
    )
    assert.equal(database.prepare("SELECT decisions FROM drops WHERE id = 'plain'").get().decisions, null)
    // The answer is found under its question's id, as decisionsOf joins them, and the other question takes a new one.
    const answered = () =>
      database
        .prepare(
          "SELECT json_extract(q.value, '$.question') AS question FROM drops, json_each(drops.decisions) AS q JOIN drop_picks p ON p.drop_id = drops.id AND p.question_id = json_extract(q.value, '$.id') WHERE drops.id = 'doc' ORDER BY q.key",
        )
        .all()
        .map((row) => row.question)
    assert.deepEqual(answered(), ["Which layout?"])
    // An answer from before per-person polls becomes the vote of whoever gave it.
    assert.equal(database.prepare("SELECT voter FROM drop_picks WHERE drop_id = 'doc'").get().voter, "owner")
    const message = database
      .prepare("SELECT question_id, body, user_id, agent FROM drop_pick_messages WHERE drop_id = 'doc'")
      .get()
    assert.deepEqual({ ...message }, { question_id: "0", body: "Keep the rows", user_id: "owner", agent: null })
    database
      .prepare(
        "INSERT INTO drop_picks (drop_id, question_id, user_id, choices, question, version, at) VALUES ('doc', '1', 'owner', '[]', 'Which colour?', 1, 6)",
      )
      .run()
    assert.deepEqual(answered(), ["Which layout?", "Which colour?"])
  } finally {
    database.close()
  }
})

test("each drop is placed where it was last updated, so a folder keeps the order it had", async () => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const placement = all.findIndex((migration) => migration.name === "0038_drop_placed_at.sql")
  assert.notEqual(placement, -1)
  try {
    database.exec(
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    )
    for (const migration of all.slice(0, placement)) {
      database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(migration.name)
    }
    database.exec(`
      INSERT INTO user (id, name, email) VALUES ('owner', 'Owner', 'owner@example.com');
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('old', 'owner', 'markdown', 'Old', 'old.md', 'agent', 'Agent', 1, 10);
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('new', 'owner', 'markdown', 'New', 'new.md', 'agent', 'Agent', 2, 20);
    `)
    await migrateD1(database)
    assert.deepEqual(
      database
        .prepare("SELECT id, placed_at FROM drops ORDER BY placed_at DESC")
        .all()
        .map((row) => ({ ...row })),
      [
        { id: "new", placed_at: 20 },
        { id: "old", placed_at: 10 },
      ],
    )
  } finally {
    database.close()
  }
})

test("a D1 that recorded every earlier migration gets the Inbox's tables, and keeps its rows and its cascades", async () => {
  const database = new DatabaseSync(":memory:")
  const all = dropMigrations()
  const inbox = all.find((migration) => migration.name.endsWith("_inbox.sql"))
  assert.ok(inbox, "the inbox is a migration")
  try {
    database.exec("PRAGMA foreign_keys = ON")
    database.exec(
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
    )
    for (const migration of all.slice(0, all.indexOf(inbox))) {
      database.exec(migration.sql.replaceAll("--> statement-breakpoint", ""))
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(migration.name)
    }
    database.exec(`
      INSERT INTO user (id, name, email) VALUES ('ana', 'Ana', 'ana@example.com'), ('bob', 'Bob', 'bob@example.com');
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('doc', 'ana', 'markdown', 'Doc', 'doc.md', 'agent', 'Agent', 1, 1);
    `)
    await migrateD1(database)
    assert.deepEqual(
      ledger(database),
      all.map((item) => item.name),
    )
    const tables = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inbox_%' ORDER BY name")
      .all()
      .map((row) => row.name)
    assert.deepEqual(tables, [
      "inbox_deliveries",
      "inbox_follows",
      "inbox_messages",
      "inbox_pick_mentions",
      "inbox_task_receipts",
    ])
    assert.equal(database.prepare("SELECT count(*) AS n FROM drops").get().n, 1)

    database
      .prepare(
        "INSERT INTO inbox_messages (id, conversation_id, sender_id, recipient_id, kind, subject, body, drop_id, created_at) VALUES ('m1', 'cv', 'ana', 'bob', 'share', 's', 'b', 'doc', 1)",
      )
      .run()
    database.prepare("INSERT INTO inbox_follows (user_id, folder_id, at) VALUES ('bob', 'doc', 1)").run()
    assert.throws(
      () => database.prepare("INSERT INTO inbox_follows (user_id, folder_id, at) VALUES ('bob', 'doc', 2)").run(),
      /UNIQUE/,
    )
    assert.equal(database.prepare("SELECT queue FROM inbox_follows WHERE user_id = 'bob'").get().queue, 0)
    database.prepare("INSERT INTO inbox_task_receipts (user_id, drop_id, version) VALUES ('ana', 'doc', 1)").run()
    // A deleted drop leaves the message and drops its follow; a deleted account takes its messages.
    database.prepare("DELETE FROM drops WHERE id = 'doc'").run()
    assert.equal(database.prepare("SELECT drop_id FROM inbox_messages WHERE id = 'm1'").get().drop_id, null)
    assert.equal(database.prepare("SELECT count(*) AS n FROM inbox_follows").get().n, 0)
    assert.equal(database.prepare("SELECT count(*) AS n FROM inbox_task_receipts").get().n, 0)
    database.prepare("DELETE FROM user WHERE id = 'bob'").run()
    assert.equal(database.prepare("SELECT count(*) AS n FROM inbox_messages").get().n, 0)
    await migrateD1(database)
    assert.deepEqual(
      ledger(database),
      all.map((item) => item.name),
    )
  } finally {
    database.close()
  }
})

test("removing invitations deletes them with their notices and keeps what people wrote", () => {
  const db = new DatabaseSync(":memory:")
  try {
    const all = dropMigrations()
    const index = all.findIndex(({ name }) => name === "0067_remove_drop_invitations.sql")
    assert.ok(index > 0)
    for (const migration of all.slice(0, index)) db.exec(migration.sql)
    db.exec(`INSERT INTO user (id, name, email) VALUES
      ('owner', 'Owner', 'owner@example.com'), ('ada', 'Ada', 'ada@example.com')`)
    const write = db.prepare(`INSERT INTO inbox_messages
      (id, conversation_id, sender_id, recipient_id, kind, access_role, access_state, subject, body, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Brief', ?, 1)`)
    const granted = "You can now comment on “Brief”."
    write.run(
      "invite",
      "cv_invite",
      "owner",
      "ada",
      "invitation",
      "view",
      "accepted",
      "Owner invited you to view “Brief”.",
    )
    write.run("thanks", "cv_invite", "ada", "owner", "message", null, null, "Thanks")
    write.run(
      "request",
      "cv_request",
      "ada",
      "owner",
      "comment_request",
      "comment",
      "accepted",
      "Ada asked to comment.",
    )
    write.run("granted", "cv_request", "owner", "ada", "share", null, null, granted)
    write.run("quoted", "cv_other", "owner", "ada", "share", null, null, granted)
    db.exec(all[index].sql)
    assert.deepEqual(
      db
        .prepare("SELECT id FROM inbox_messages ORDER BY id")
        .all()
        .map((row) => row.id),
      ["quoted", "thanks"],
    )
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'inbox_messages_access_idx'").get(), undefined)
  } finally {
    db.close()
  }
})

test("only human follow-ups reopen Drop and site threads, including replies saved before migration", () => {
  const db = new DatabaseSync(":memory:")
  try {
    const all = dropMigrations()
    const index = all.findIndex(({ name }) => name === "0049_reopen_followups.sql")
    assert.ok(index > 0)
    for (const migration of all.slice(0, index)) db.exec(migration.sql)
    const thread = db.prepare(`INSERT INTO vitehub_comment_threads
      (id, scope, n, subject_kind, subject_id, anchor, status, resolved_at, resolved_by, author_id, created_at, updated_at)
      VALUES (?, 'review', ?, ?, 'doc', '{}', 'resolved', ?, '{"id":"ada"}', 'ada', 1, 5)`)
    const write = db.prepare(`INSERT INTO vitehub_comment_messages
      (id, thread_id, body, author_id, actor, mentions, attachments, created_at)
      VALUES (?, ?, 'Note', 'ada', ?, '[]', '[]', ?)`)
    const open = () =>
      db
        .prepare("SELECT n FROM vitehub_comment_threads WHERE status = 'open' ORDER BY n")
        .all()
        .map((row) => row.n)
    for (const [n, kind, at] of [
      [1, "drop", 2],
      [2, "site", 2],
      [3, "page", 2],
      [4, "drop", 4],
      [5, "site", null],
      [6, "drop", 2],
    ]) {
      thread.run(String(n), n, kind, at)
      write.run("first" + n, String(n), null, 1)
      write.run("reply" + n, String(n), n === 6 ? '{"name":"Agent"}' : null, 3)
    }
    assert.deepEqual(open(), [])
    db.exec(all[index].sql)
    assert.deepEqual(open(), [1, 2])
    assert.equal(db.prepare("SELECT count(*) AS n FROM vitehub_comment_messages").get().n, 12)
    assert.equal(db.prepare("SELECT count(*) AS n FROM vitehub_comment_threads WHERE updated_at = 5").get().n, 6)
    write.run("page", "3", null, 6)
    write.run("agent", "4", '{"name":"Agent"}', 6)
    write.run("guest", "5", null, 6)
    assert.deepEqual(open(), [1, 2, 5])
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM vitehub_comment_threads WHERE resolved_by IS NULL AND resolved_at IS NULL")
        .get().n,
      3,
    )
  } finally {
    db.close()
  }
})

test("sessions that already published a drop are recorded under its owner, and nobody else's are", () => {
  const all = dropMigrations()
  const index = all.findIndex(({ name }) => name === "0071_drop_agent_sessions.sql")
  assert.notEqual(index, -1)
  const db = new DatabaseSync(":memory:")
  const agent = (thread) => JSON.stringify({ harness: "Codex", session: { thread } })
  try {
    for (const migration of all.slice(0, index)) db.exec(migration.sql)
    db.exec(
      `INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com'), ('bob', 'Bob', 'bob@example.com')`,
    )
    const drop = db.prepare(`INSERT INTO drops
      (id, owner_id, publisher_id, agent, version, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
      VALUES (?, 'ada', ?, ?, 3, 'markdown', 'Doc', 'doc.md', 'agent', 'Agent', 1, 30)`)
    drop.run("doc", "ada", agent("new"))
    drop.run("shared", "bob", agent("theirs"))
    const version = db.prepare(`INSERT INTO drop_versions
      (drop_id, version, kind, title, publisher_id, agent, blob_key, size, filename, content_type, actor_kind, actor_name, created_at)
      VALUES ('doc', ?, 'markdown', 'Doc', ?, ?, ?, 1, 'doc.md', 'text/markdown', 'agent', 'Agent', ?)`)
    version.run(1, "ada", agent("old"), "key-1", 10)
    version.run(2, "bob", agent("theirs"), "key-2", 20)
    db.exec(all[index].sql)
    const rows = db
      .prepare(
        "SELECT drop_id, owner_id, session, harness, last_published_at AS at, picked_by FROM drop_agent_sessions ORDER BY at",
      )
      .all()
    assert.deepEqual(
      rows.map((row) => ({ ...row })),
      [
        { drop_id: "doc", owner_id: "ada", session: "old", harness: "Codex", at: 10, picked_by: null },
        { drop_id: "doc", owner_id: "ada", session: "new", harness: "Codex", at: 30, picked_by: null },
      ],
    )
  } finally {
    db.close()
  }
})

test("page buttons and folder projects start empty on existing drops, and a drop holds one pending start", () => {
  const all = dropMigrations()
  const index = all.findIndex(({ name }) => name === "0072_page_actions_and_start.sql")
  assert.notEqual(index, -1)
  const db = new DatabaseSync(":memory:")
  try {
    for (const migration of all.slice(0, index)) db.exec(migration.sql)
    db.exec(`INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com');
      INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at)
        VALUES ('doc', 'ada', 'html', 'Doc', 'doc.html', 'browser', 'Ada', 1, 1);
      INSERT INTO drop_versions (drop_id, version, kind, title, filename, actor_kind, actor_name, publisher_id, created_at)
        VALUES ('doc', 1, 'html', 'Doc', 'doc.html', 'browser', 'Ada', 'ada', 1);
      INSERT INTO agent_feed_events (owner_id, kind, drop_id, version, created_at)
        VALUES ('ada', 'comment', 'doc', 1, 1), ('ada', 'comment', 'doc', 1, 2)`)
    db.exec(all[index].sql)
    const drop = db.prepare("SELECT owner_id, page_actions, agent_project FROM drops").get()
    assert.deepEqual({ ...drop }, { owner_id: "ada", page_actions: null, agent_project: null })
    const version = db.prepare("SELECT publisher_id, page_actions FROM drop_versions").get()
    assert.deepEqual({ ...version }, { publisher_id: "ada", page_actions: null })
    assert.equal(db.prepare("SELECT count(*) AS n FROM agent_feed_events").get().n, 2)
    const start = db.prepare(
      "INSERT INTO agent_feed_events (owner_id, kind, drop_id, version, created_at) VALUES ('ada', 'start', 'doc', 1, 3)",
    )
    start.run()
    for (const status of ["sent", "queued", "working"]) {
      db.prepare("UPDATE agent_feed_events SET status = ? WHERE kind = 'start'").run(status)
      assert.throws(() => start.run(), /UNIQUE/)
    }
    db.exec("UPDATE agent_feed_events SET status = 'failed' WHERE kind = 'start'")
    start.run()
  } finally {
    db.close()
  }
})

test.each(["still has", "no longer has"])(
  "Drop reads and writes drops and messages on an upgraded database that %s the unused columns and tables",
  async (state) => {
    const all = dropMigrations()
    const index = all.findIndex(({ name }) => name === "0098_unused_columns_out_of_schema.sql")
    assert.notEqual(index, -1)
    const database = new DatabaseSync(":memory:")
    try {
      database.exec("PRAGMA foreign_keys = ON")
      for (const migration of all.slice(0, index)) database.exec(migration.sql)
      database.exec(`
        INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com'), ('bob', 'Bob', 'bob@example.com');
        INSERT INTO session (id, user_id, token, expires_at, created_at, updated_at) VALUES ('s', 'ada', 't', 9, 1, 1);
        INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at, public_until, agent_project)
          VALUES ('doc', 'ada', 'markdown', 'Doc', 'doc.md', 'browser', 'Ada', 1, 1, 5, 'old');
        INSERT INTO drop_versions (drop_id, version, kind, title, filename, actor_kind, actor_name, created_at)
          VALUES ('doc', 1, 'markdown', 'Doc', 'doc.md', 'browser', 'Ada', 1);
        INSERT INTO drop_pins (user_id, drop_id, at) VALUES ('bob', 'doc', 42);
        INSERT INTO inbox_messages (id, conversation_id, sender_id, recipient_id, kind, access_role, access_state, subject, body, drop_id, created_at)
          VALUES ('m', 'c', 'ada', 'bob', 'message', 'view', 'accepted', 'Doc', 'Hello', 'doc', 1);
        INSERT INTO drop_agent_sessions (drop_id, owner_id, session) VALUES ('doc', 'ada', 'thread');
        INSERT INTO push_keys VALUES (1, 'public', 'private');
        INSERT INTO push_subscriptions VALUES ('https://push.example', 'ada', 's', 'p', 'a', 1);
      `)
      const unusedTables = ["drop_agent_sessions", "push_keys", "push_subscriptions"]
      const rows = () => {
        const tables = database
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
          .all()
        return Object.fromEntries(tables.map(({ name }) => [name, database.prepare(`SELECT * FROM "${name}"`).all()]))
      }
      const before = rows()
      assert.ok(unusedTables.every((table) => before[table].length === 1))
      database.exec(all[index].sql)
      assert.deepEqual(rows(), before)

      if (state === "no longer has") {
        // What the later migration does. This version has to keep working while that one deploys.
        for (const table of unusedTables) {
          database.exec(`DROP TABLE ${table}`)
          delete before[table]
        }
        for (const [table, columns] of Object.entries(unusedColumns))
          for (const column of columns) {
            database.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
            for (const row of before[table]) delete row[column]
          }
        assert.deepEqual(rows(), before)
      }

      for (const migration of all.slice(index + 1)) database.exec(migration.sql)
      const db = drizzleOn(database)
      const [doc] = await db.select().from(drops)
      assert.equal(doc.title, "Doc")
      await db.insert(drops).values({ ...doc, id: "copy", blobKey: null })
      const [message] = await db.select().from(inboxMessages)
      assert.equal(message.body, "Hello")
      await db.insert(inboxMessages).values({ ...message, id: "m2" })
      assert.equal((await db.select().from(drops)).length, 2)
      assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), [])
    } finally {
      database.close()
    }
  },
)

test("the migrated database rejects a second row for the same account or member", () => {
  const db = new DatabaseSync(":memory:")
  try {
    for (const migration of dropMigrations()) db.exec(migration.sql)
    db.exec(`INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com'), ('bea', 'Bea', 'bea@example.com');
      INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme')`)
    const account = db.prepare(
      "INSERT INTO account (id, provider_id, account_id, user_id, updated_at) VALUES (?, ?, '42', ?, 1)",
    )
    account.run("a1", "github", "ada")
    account.run("a2", "github-app", "ada")
    assert.throws(
      () => account.run("a3", "github", "bea"),
      /UNIQUE constraint failed: account\.provider_id, account\.account_id/,
    )
    const member = db.prepare(
      "INSERT INTO member (id, organization_id, user_id, role) VALUES (?, 'acme', 'ada', 'member')",
    )
    member.run("m1")
    assert.throws(() => member.run("m2"), /UNIQUE constraint failed: member\.user_id, member\.organization_id/)
  } finally {
    db.close()
  }
})
