// SQLite apps open a file. The profiler gives them its own file and listens inside the app's process.
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ProfileError, runToEnd } from "./workspace.mjs";

const HOOK = new URL("./sqlite-hook.mjs", import.meta.url).href;

export async function startSqlite(home) {
  const { DatabaseSync } = await import("node:sqlite");
  const out = join(home, "statements.jsonl");
  let tables = {}, seen = 0;
  const lines = () => (existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean) : []);
  return {
    type: "sqlite",
    env: { NODE_OPTIONS: `--import=${HOOK}`, TENET_PROFILE_STATEMENTS: out },
    async create(name, { copy, root, schema, migrate, seed, scale, cwd, env }) {
      const dir = join(home, "sqlite");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${name}.db`);
      for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
      const exec = (path) => {
        const db = new DatabaseSync(file);
        try {
          db.exec(readFileSync(path, "utf8").replace(/:scale\b/g, String(scale)));
        } catch (error) {
          throw new ProfileError(`${path}: ${error.message}`);
        } finally {
          db.close();
        }
      };
      for (const pattern of schema ?? []) {
        const files = globSync(pattern, { cwd: copy }).sort();
        if (!files.length) throw new ProfileError(`no file matches "${pattern}" (database.schema in .perf/config.json)`);
        for (const path of files) exec(join(copy, path));
      }
      if (migrate) await runToEnd(migrate.replaceAll("{databaseUrl}", file), { cwd, env, log: join(home, "migrate.log"), offline: true });
      if (seed) exec(join(root, seed));
      const db = new DatabaseSync(file);
      db.exec("ANALYZE");
      const names = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
      tables = Object.fromEntries(names.map((t) => [t.name, db.prepare(`SELECT count(*) AS n FROM "${t.name}"`).get().n]));
      db.close();
      return { url: file, tables };
    },
    async record(on) {
      rmSync(`${out}.on`, { force: true });
      writeFileSync(out, "");
      seen = 0;
      if (on) writeFileSync(`${out}.on`, "");
    },
    async mark() { seen = lines().length; },
    async statements() {
      const all = lines(), fresh = all.slice(seen);
      seen = all.length;
      return fresh.map((line) => {
        const { sql, ms, rows, plan } = JSON.parse(line);
        // SQLite does not say how many rows it read. A full scan without an index reads the whole table.
        const scans = plan.map((step) => step.match(/^SCAN (\w+)(?! USING)(?: AS \w+)?(.*)$/)).filter((m) => m && !/USING/.test(m[2]) && tables[m[1]] !== undefined)
          .map(([, table]) => ({ table, read: tables[table], each: tables[table], kept: rows, index: null }));
        return { text: sql, ms, rows, scans };
      });
    },
    async stop() { rmSync(join(home, "sqlite"), { recursive: true, force: true }); },
  };
}
