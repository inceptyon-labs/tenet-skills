---
name: tenet-database-migrations
description: "Audits migration safety: destructive changes, constraints, rollbacks, transactions, locks, backfills, and on-device stores."
when_to_use: "tenet database-migrations, tenet-database-migrations dimension, Tenet database migration safety audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-database-migrations."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Database Migrations

Audits database evolution risk. This catches schema changes that can break production data, lock large tables, or leave the app unable to roll back safely.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted),
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports).

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [sql, typescript, javascript, python, go, ruby]
  heuristic: [swift, dart, kotlin, java, csharp, php]
  config-only: [yaml, json]
```

## Procedure

### Step 0: Detect Applicability

Applicable when the repo contains migrations or schema files:
- `migrations/`, `db/migrate/`, `prisma/schema.prisma`, `drizzle`, `knex`, `typeorm`, `sequelize`, Alembic, Django migrations, Rails migrations, Flyway, Liquibase

Also applicable when an app keeps a local database on the user's device (SwiftData, Core Data,
Room, sqflite, Drift, GRDB). Those have migrations too, and a bad one loses user data with no
server-side backup.

```bash
git ls-files -- '*migrations/*' '*migrate/*' '*.prisma' '*drizzle*' '*alembic*' '*.sql' '*.xcdatamodeld/*' | head -60
git grep -lP "import (SwiftData|CoreData|GRDB)\b|[mM]odelContainer\(|NSPersistent(CloudKit)?Container\(|DatabaseMigrator|androidx\.room|@Database\(|RoomDatabase|package:(sqflite|drift)|onUpgrade\s*[:(]|openDatabase\(|MigrationStrategy" -- '*.swift' '*.kt' '*.java' '*.dart'
```

If both are empty, write `score: null`, `applicable: false`.

**Identify the engine** (Postgres, MySQL, SQLite, D1, a device store) from the driver, the
connection string and the migration dialect, and record it in `notes`. Several checks below apply
to one engine only.

**Project scale.** Classify the project per `shared/project-scale.md` before scoring anything. Findings
marked *(scaled)* below are `info` at `solo` scale and keep the listed severity at `team` scale.

### Step 1: Destructive Operations

```bash
git grep -nPi '\b(DROP\s+(TABLE|COLUMN|INDEX|SCHEMA|TYPE)|TRUNCATE\b|ALTER\s+TABLE\s+\S+\s+DROP\b|ALTER\s+COLUMN\s+\S+\s+((SET\s+DATA\s+)?TYPE|SET\s+NOT\s+NULL)|ADD\s+(COLUMN\s+)?(?!CONSTRAINT\b)\S+\s+(?!.*\bDEFAULT\b).*\bNOT\s+NULL|RENAME\s+(COLUMN|TO)\b|DELETE\s+FROM\s+[\w."`]+\s*;|(drop|rename)_?(Table|Column)|(remove|change|alter)_?Column|DeleteModel|(Remove|Rename|Alter)Field|RenameModel)' -- '*.sql' '*migration*' '*migrate*' '*alembic*' '*drizzle*'
```

For each hit, check whether the application code still reads what is being removed
(`git grep` the table or column name outside the migrations). A drop of something the code no
longer references, after an earlier release stopped using it, is the correct last step of a phased
change and is not a finding.

Scan migrations for:
- `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, destructive `ALTER TYPE`, `DELETE FROM` without `WHERE`
- column type narrowing (`SET DATA TYPE integer` on a text column)
- `NOT NULL` on a new or existing column without a default or an earlier backfill: the migration fails on a table that has rows
- a table or column rename: the version that is still running during the deploy queries the old name

**SQLite and D1 table rebuild.** SQLite cannot change most column properties in place, so Drizzle writes
``CREATE TABLE `__new_users` ``, `INSERT INTO ... SELECT`, ``DROP TABLE `users` `` and a rename. That keeps
the data: do not report its `DROP TABLE`. Check that the `INSERT ... SELECT` copies every column the code
still uses. On D1 also look for child tables:

```bash
git grep -nPi "ON\s+DELETE\s+CASCADE|onDelete:\s*[\"']?cascade" -- '*.sql' '*.ts' '*.js' '*.prisma'
```

A D1 migration cannot switch foreign keys off, so `PRAGMA foreign_keys=OFF` has no effect there, and
`PRAGMA defer_foreign_keys` does not stop a cascade. If a table references the rebuilt one with
`ON DELETE CASCADE`, the `DROP TABLE` deletes its rows.

**Schema push in a deploy path.** These commands change the database without a reviewed migration and
accept data loss without asking:

```bash
git grep -nP "(drizzle-kit\s+push|db:push)\b.*--force|prisma\s+db\s+push\b.*--(accept-data-loss|force-reset)|prisma\s+migrate\s+reset\b" -- '*package.json' '*.yml' '*.yaml' '*.toml' '*.sh' '*Makefile' '*justfile' '*Dockerfile*' '*.js' '*.mjs' '*.ts'
```

Report one only when a deploy script, CI job, container entrypoint or build script runs it against a
database that holds real data. A script a developer runs against a local database is not a finding.

Severity:
- `critical`: a migration removes or narrows data the current code still reads or writes (`DB-001`); a D1 rebuild that deletes child rows (`DB-002`); a schema push that accepts data loss in a deploy path (`DB-003`)
- `major`: `NOT NULL` without a default or backfill (`DB-004`); a destructive, narrowing or renaming migration with no phased rollout (`DB-005`) *(scaled)*

### Step 2: Constraints That Keep Data Valid

Check schemas and migrations for:
- A key the code treats as unique (looked up with `findUnique`, `LIMIT 1` or an upsert) with no unique constraint or unique index
- A column that holds another table's id with no foreign key, or a foreign key with no `ON DELETE` behavior where the code deletes the parent
- Nullable columns the code uses as required fields

An index that only makes a query faster belongs to `performance`.

Severity:
- `major`: missing unique constraint on a key the code treats as unique (`DB-010`)
- `minor`: missing foreign key or `ON DELETE` behavior that leaves orphaned rows (`DB-011`); nullable column used as required (`DB-012`)

### Step 3: Transaction and Lock Safety

Look for migration frameworks and whether migrations run in transactions. Flag long-lock operations:
- `CREATE INDEX` without `CONCURRENTLY` on a Postgres table the repo shows is high-volume (events, logs, messages, or a table the docs size). Postgres only: SQLite, D1 and MySQL have no `CONCURRENTLY`, so never raise this for them
- adding columns with volatile defaults
- large backfills in a single transaction

Also flag `CREATE INDEX CONCURRENTLY` in a migration that runs inside a transaction: Postgres rejects it and
the deploy fails. Drizzle's `migrate()` for node-postgres and postgres.js runs all pending migrations in one
transaction. The `neon-http` one uses none. Such an index has to be created outside the migrator.

Severity:
- `major`: long lock on a high-volume table (`DB-020`); large backfill in one transaction (`DB-021`); concurrent index inside a transaction (`DB-022`)

### Step 4: Rollback and Backup

Check down migrations, rollback files, and backup notes. Rolling back a deploy belongs to `release-ops`.

Severity:
- `major`: irreversible migration with no backup or restore step (`DB-030`) *(scaled)*
- `minor`: a down migration exists but does not undo everything its up migration does (`DB-031`)
- `info`: backup policy exists but not linked from migration docs (`DB-032`)

### Step 5: Seed and Fixture Safety

Flag production migrations that insert fake users, reset passwords, or seed broad permissions. A default
login such as `admin`/`changeme` belongs to `security`.

Severity:
- `critical`: a production migration grants admin or broad privileges to accounts that should not have them (`DB-040`)
- `major`: seed data mutates production behavior unexpectedly (`DB-041`)

### Step 5b: On-Device Stores (SwiftData, Core Data, GRDB, Room, sqflite, Drift)

Skip when Step 0 found no device store. A failed migration here cannot be fixed from a server:
the user's only copy is the one being migrated.

```bash
# Destructive fallbacks and store setup
git grep -nP "fallbackToDestructiveMigration|destructiveFallback|eraseDatabaseOnSchemaChange|destroyPersistentStore|removeItem\(at:|deleteDatabase\(|recreateAll|deleteTable\(|[mM]odelContainer\(|NSPersistent(CloudKit)?Container\(|cloudKitDatabase" -- '*.swift' '*.kt' '*.java' '*.dart'
# SwiftData constraints and versions
git grep -nP "@Attribute\([^)]*(\.unique\b|originalName:)|#Unique<|deleteRule:\s*\.deny|VersionedSchema|SchemaMigrationPlan|MigrationStage\." -- '*.swift'
# CloudKit sync is on when the entitlements name a container
git grep -n "icloud-container-identifiers" -- '*.entitlements'
# Versions and upgrade steps
git grep -nP "\bversion\s*[:=]\s*\d+|schemaVersion|onUpgrade|onCreate|@Database\(|addMigrations\(|autoMigrations|registerMigration\(" -- '*.dart' '*.kt' '*.java' '*.swift'
```

Read each hit and report only these:

- **Destructive fallback.** The store is deleted and recreated when it fails to open or migrate:
  Room's `fallbackToDestructiveMigration()`, a `catch` that removes the store file and builds a
  fresh `ModelContainer` or persistent container, Drift's `destructiveFallback`, GRDB's
  `eraseDatabaseOnSchemaChange = true` outside `#if DEBUG`, Drift or sqflite code that drops and
  recreates tables in `onUpgrade`. Every user loses their data on the next schema change that fails.
- **Version raised with no upgrade path.** sqflite or Drift `version`/`schemaVersion` above 1 with
  no `onUpgrade` covering the step from the previous version; a Room `version` bump with no
  matching `Migration` and no auto-migration. Existing installs keep the old tables and crash on
  the first query for a new column.
- **SwiftData change that is not a lightweight migration**, with no `SchemaMigrationPlan`:
  a property renamed without `@Attribute(originalName:)`, a type changed, or an optional made
  required with no default. Confirm from `git log -p` on the model file that the shipped schema
  differs. The container fails to load for existing users.
- **CloudKit-synced SwiftData or Core Data model that CloudKit cannot hold**: a unique constraint
  (`@Attribute(.unique)`, `#Unique`), a non-optional property with no default, a non-optional
  relationship, or a `.deny` delete rule, in a model whose container syncs with CloudKit. SwiftData
  syncs by default when the entitlements list an iCloud container, unless the configuration sets
  `cloudKitDatabase: .none`.
- **Change that a released CloudKit schema does not allow.** After the schema is promoted to
  production, record types and fields can only be added. Deleting or renaming a synced model or
  attribute, or changing its type, breaks sync between app versions.

Severity:
- `critical`: destructive fallback on a store holding data the user created and cannot get back (`DB-050`)
- `major`: destructive fallback on a store that is a rebuildable cache of server data (`DB-051`); a version
  raised with no upgrade path (`DB-052`); a non-lightweight SwiftData change with no migration plan (`DB-053`);
  a model CloudKit cannot hold (`DB-054`); a change a released CloudKit schema does not allow (`DB-055`)
- `minor`: `fatalError` as the only handling when the container fails to load (`DB-056`)

### Step 6: Compile and Score

Every finding uses:
- `dimension: "database-migrations"`
- `rule_id` from `rubric.md`
- `confidence: "native"` for parsed SQL/framework migrations, `heuristic` for grep-only checks
- fix_prompts following `shared/fix_prompt_template.md`
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries
- Use `Line: N/A` in the `fix_prompt` and top-level `line: null` for schema-level or migration-policy gaps without an exact source line

## Output

- `.healthcheck/reports/database-migrations.json`

```json
{
  "key": "database-migrations",
  "score": 91,
  "weight": 1.1,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Drizzle on D1, 14 migrations, solo scale. Migration 0009 rebuilds `users`, which deletes the rows of `sessions` through ON DELETE CASCADE. No on-device store.",
  "metrics": {
    "engine": "d1",
    "migration_file_count": 14,
    "destructive_operation_count": 3,
    "rollback_coverage": 0,
    "long_lock_risk_count": 0,
    "missing_constraint_count": 2,
    "device_store_count": 0,
    "frameworks_detected": ["drizzle"]
  },
  "checks": [
    { "name": "Destructive operations", "status": "failed", "count": 2, "description": "Read 14 migrations; 2 of 3 rebuilds keep all data" },
    { "name": "Schema push in a deploy path", "status": "passed" },
    { "name": "Constraints", "status": "failed", "count": 2 },
    { "name": "Locks and transactions", "status": "skipped", "description": "Postgres only" },
    { "name": "Rollback and backup", "status": "info", "count": 1 },
    { "name": "On-device stores", "status": "skipped", "description": "None found" }
  ],
  "findings": [
    { "rule_id": "DB-002", "severity": "critical", "title": "Rebuilding users deletes all sessions rows", "file": "drizzle/0009_users.sql", "line": 12, "confidence": "native", ... }
  ]
}
```

The counts behind this score are 1 critical (`DB-002`), 2 major (`DB-004`, `DB-010`), 1 minor (`DB-011`) and 1
info (`DB-030` at solo scale).

## Constraints

- Do not flag generated migration snapshots as problems unless they contain dangerous operations.
- Consider framework conventions; for example, Rails/Django generated down migrations can be acceptable if reversible.
- Prefer phased migration advice: expand, backfill, dual-read/write, contract.
