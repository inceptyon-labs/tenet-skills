# Tenet Database Migrations — Rubric

## Scoring

`score = max(0, min(100, int(raw + 0.5)))`, where `raw = 100 - 5*critical - 2*major - 0.5*minor`.

## Finding Categories

One severity per rule. *(scaled)* rules are `info` at `solo` scale (`shared/project-scale.md`).

| ID | Check | Severity | Confidence |
|---|---|---|---|
| DB-001 | Migration removes or narrows data the current code still reads or writes | critical | native / heuristic |
| DB-002 | D1 table rebuild drops a parent table and `ON DELETE CASCADE` deletes the child rows | critical | native |
| DB-003 | Deploy path runs a schema push that accepts data loss (`drizzle-kit push --force`, `prisma db push --accept-data-loss`) | critical | native |
| DB-004 | `NOT NULL` on a new or existing column without a default or an earlier backfill | major | native |
| DB-005 | Destructive, narrowing or renaming migration with no phased rollout *(scaled)* | major | native / heuristic |
| DB-010 | No unique constraint on a key the code treats as unique | major | native |
| DB-011 | Missing foreign key or `ON DELETE` behavior that leaves orphaned rows | minor | native |
| DB-012 | Nullable column the code uses as required | minor | native |
| DB-020 | Long lock on a high-volume Postgres table | major | native / heuristic |
| DB-021 | Large backfill in one transaction | major | native / heuristic |
| DB-022 | `CREATE INDEX CONCURRENTLY` inside a transaction | major | native |
| DB-030 | Irreversible migration with no backup or restore step *(scaled)* | major | heuristic |
| DB-031 | Down migration does not undo everything its up migration does | minor | native |
| DB-032 | Backup policy exists but is not linked from the migration docs | info | heuristic |
| DB-040 | Production migration grants admin or broad privileges to accounts that should not have them | critical | native |
| DB-041 | Seed data changes production behavior unexpectedly | major | native |

### On-device stores

| ID | Check | Severity | Confidence |
|---|---|---|---|
| DB-050 | Destructive fallback on a store holding data the user created and cannot get back | critical | heuristic |
| DB-051 | Destructive fallback on a store that is a rebuildable cache of server data | major | heuristic |
| DB-052 | Schema version raised with no upgrade path (Room, sqflite, Drift) | major | heuristic |
| DB-053 | SwiftData change that is not a lightweight migration, with no `SchemaMigrationPlan` | major | heuristic |
| DB-054 | CloudKit-synced model that CloudKit cannot hold | major | heuristic |
| DB-055 | Delete, rename or type change in a CloudKit schema that is already in production | major | heuristic |
| DB-056 | `fatalError` as the only handling when the container fails to load | minor | heuristic |

Owned elsewhere (`shared/ownership.md`): an index that only makes a query faster (`performance`), a default
login in a seed (`security`), rolling back a deploy (`release-ops`).

## Metrics

- `engine`
- `migration_file_count`
- `destructive_operation_count`
- `rollback_coverage`
- `long_lock_risk_count`
- `missing_constraint_count`
- `device_store_count`
- `frameworks_detected`
