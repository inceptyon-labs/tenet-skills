// A throwaway Postgres server that reports every statement the app runs, with its plan.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, globSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ProfileError, cleanEnv, freePort, runToEnd, start, tail, tool } from "./workspace.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function findBin() {
  const dirs = [
    // Homebrew's folders are links, which a pattern does not look inside, so "bin" is added afterwards.
    ...["/opt/homebrew/opt/postgresql@*", "/usr/local/opt/postgresql@*", "/usr/lib/postgresql/*"].flatMap((pattern) => globSync(pattern)).map((dir) => join(dir, "bin")),
    "/Applications/Postgres.app/Contents/Versions/latest/bin",
    ...(process.env.PATH ?? "").split(":"),
  ].filter((dir) => existsSync(join(dir, "initdb")) && existsSync(join(dir, "postgres")) && existsSync(join(dir, "psql")));
  const version = (dir) => parseFloat(execFileSync(join(dir, "postgres"), ["--version"]).toString().match(/[\d.]+/)[0]);
  const [best] = dirs.map((dir) => ({ dir, version: version(dir) })).sort((a, b) => b.version - a.version);
  if (!best || best.version < 15) {
    throw new ProfileError("Postgres 15 or newer is needed for the throwaway database: brew install postgresql@17");
  }
  return best;
}

export async function startPostgres(home, folder = "postgres") {
  const bin = findBin();
  const data = join(home, folder);
  rmSync(data, { recursive: true, force: true });
  const env = cleanEnv();
  execFileSync(join(bin.dir, "initdb"), ["-D", data, "-U", "profiler", "-A", "trust", "-E", "UTF8", "--no-sync"], { env, stdio: "ignore" });
  const port = await freePort();
  writeFileSync(join(data, "postgresql.auto.conf"), `
listen_addresses = '127.0.0.1'
port = ${port}
unix_socket_directories = ''
fsync = off
synchronous_commit = off
full_page_writes = off
shared_buffers = '256MB'
autovacuum = off
max_wal_size = '16GB'
checkpoint_timeout = '1h'
shared_preload_libraries = 'auto_explain'
logging_collector = on
log_destination = 'jsonlog'
log_directory = 'log'
log_filename = 'postgres.log'
log_rotation_size = 0
auto_explain.log_min_duration = -1
auto_explain.log_format = json
auto_explain.log_analyze = on
auto_explain.log_timing = off
auto_explain.log_verbose = on
`);
  const server = start(join(bin.dir, "postgres"), { args: ["-D", data], cwd: home, env, log: join(home, `${folder}.log`) });
  const { Client } = createRequire(import.meta.url)(await tool("pg"));
  const connect = async (database, user = "profiler") => {
    const client = new Client({ host: "127.0.0.1", port, user, database, password: "local" });
    client.on("error", () => {});
    await client.connect();
    return client;
  };
  let admin;
  for (let i = 0; !admin; i++) {
    admin = await connect("postgres").catch(() => null);
    if (!admin && (i > 100 || server.exitCode !== null)) throw new ProfileError(`Postgres did not start:\n${tail(server.log)}`);
    if (!admin) await sleep(100);
  }
  // Like the owner role of a hosted database: it may create roles and is not limited by row security.
  await admin.query("CREATE ROLE app LOGIN PASSWORD 'local' CREATEROLE CREATEDB BYPASSRLS");

  const log = join(data, "log/postgres.json");
  let offset = 0, marks = 0;
  const readNew = () => {
    if (!existsSync(log)) return "";
    const file = openSync(log, "r"), parts = [], part = Buffer.alloc(1 << 20);
    for (let n; (n = readSync(file, part, 0, part.length, offset)) > 0; offset += n) parts.push(Buffer.from(part.subarray(0, n)));
    closeSync(file);
    return Buffer.concat(parts).toString("utf8");
  };
  // Everything logged before the mark has been written once the mark itself shows up.
  const upToMark = async () => {
    const mark = `tenet-mark-${++marks}`;
    await admin.query(`DO $$ BEGIN RAISE LOG '${mark}'; END $$`);
    let text = "";
    for (let i = 0; i < 200; i++) {
      text += readNew();
      if (text.includes(`"${mark}"`)) return text;
      await sleep(10);
    }
    throw new ProfileError("the Postgres log stopped growing");
  };

  return {
    type: "postgres",
    async create(name, { copy, root, schema, migrate, seed, scale, cwd, env: appEnv }) {
      await admin.query(`CREATE DATABASE ${name} OWNER app`);
      const url = `postgres://app:local@127.0.0.1:${port}/${name}`;
      const psql = (file) => runToEnd(join(bin.dir, "psql"), {
        args: [url, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", `scale=${scale}`, "-f", file], cwd: copy, env, log: join(home, "psql.log"),
      });
      for (const pattern of schema ?? []) {
        const files = globSync(pattern, { cwd: copy }).sort();
        if (!files.length) throw new ProfileError(`no file matches "${pattern}" (database.schema in .perf/config.json)`);
        for (const file of files) await psql(join(copy, file));
      }
      if (migrate) {
        const PATH = `${bin.dir}:${appEnv.PATH}`; // so the command can use psql
        await runToEnd(migrate, { cwd, env: { ...appEnv, PATH, DATABASE_URL: url }, log: join(home, "migrate.log"), offline: true });
      }
      if (seed) await psql(join(root, seed));
      const client = await connect(name);
      // Done now, and switched off afterwards, so that neither runs while the app is measured.
      await client.query("VACUUM ANALYZE");
      await client.query("CHECKPOINT");
      const { rows } = await client.query(`SELECT c.relname AS name, greatest(c.reltuples, 0)::bigint::int AS rows
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`);
      await client.end();
      return { url, tables: Object.fromEntries(rows.map((row) => [row.name, row.rows])) };
    },
    async record(on) {
      await admin.query(`ALTER SYSTEM SET auto_explain.log_min_duration = ${on ? 0 : -1}`);
      await admin.query("SELECT pg_reload_conf()");
      await sleep(300); // open connections pick the setting up between statements
      await upToMark();
    },
    mark: upToMark,
    async statements() {
      const found = [];
      for (const line of (await upToMark()).split("\n")) {
        if (!line.includes('"user":"app"') || !line.includes("plan:")) continue;
        const entry = JSON.parse(line);
        const [, ms, json] = entry.message.match(/^duration: ([\d.]+) ms\s+plan:\s*([\s\S]*)$/) ?? [];
        if (!json) continue;
        const { Plan, "Query Text": text } = JSON.parse(json);
        found.push({ text, ms: Number(ms), rows: Plan["Actual Rows"] * Plan["Actual Loops"], scans: scans(Plan), pairs: pairs(Plan) });
      }
      return found;
    },
    neonProxy: () => neonProxy(connect),
    async stop() {
      await admin.end().catch(() => {});
      await server.end("SIGINT");
      rmSync(data, { recursive: true, force: true });
    },
  };
}

// Rows each scan read and how many of them it kept.
function scans(plan) {
  const own = [];
  if (plan["Relation Name"] && /Scan$/.test(plan["Node Type"])) {
    const loops = plan["Actual Loops"] ?? 1;
    const kept = (plan["Actual Rows"] ?? 0) * loops;
    const dropped = ((plan["Rows Removed by Filter"] ?? 0) + (plan["Rows Removed by Index Recheck"] ?? 0)) * loops;
    own.push({ table: plan["Relation Name"], read: Math.round(kept + dropped), each: Math.round((kept + dropped) / Math.max(loops, 1)), kept: Math.round(kept), index: plan["Index Name"] ?? (plan["Node Type"] === "Seq Scan" ? null : "bitmap") });
  }
  return [...own, ...(plan.Plans ?? []).flatMap(scans)];
}

// Row pairs a join compared one by one and threw away.
const pairs = (plan) => Math.round((plan["Rows Removed by Join Filter"] ?? 0) * (plan["Actual Loops"] ?? 1))
  + (plan.Plans ?? []).reduce((sum, child) => sum + pairs(child), 0);

// Answers the HTTP protocol of @neondatabase/serverless from the local server.
async function neonProxy(connect) {
  const idle = new Map();
  const withClient = async (database, work) => {
    const pool = idle.get(database) ?? [];
    idle.set(database, pool);
    const client = pool.pop() ?? (await connect(database, "app"));
    try {
      return await work(client);
    } finally {
      pool.push(client);
    }
  };
  const run = async (client, { query, params }, arrays) => {
    const result = await client.query({ text: query, values: params ?? [], rowMode: "array", types: { getTypeParser: () => (value) => value } });
    const last = Array.isArray(result) ? result.at(-1) : result;
    const fields = last.fields.map((field) => ({ ...field }));
    const rows = arrays ? last.rows : last.rows.map((row) => Object.fromEntries(row.map((value, i) => [fields[i].name, value])));
    return { command: last.command, rowCount: last.rowCount, rows, fields, rowAsArray: arrays };
  };
  const server = createServer(async (req, res) => {
    const reply = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    try {
      let text = "";
      for await (const part of req) text += part;
      const body = JSON.parse(text);
      const database = new URL(req.headers["neon-connection-string"]).pathname.slice(1);
      const arrays = req.headers["neon-array-mode"] === "true";
      reply(200, await withClient(database, async (client) => {
        if (!body.queries) return run(client, body, arrays);
        const level = req.headers["neon-batch-isolation-level"]?.replace(/([a-z])([A-Z])/g, "$1 $2");
        await client.query(`BEGIN${level ? ` ISOLATION LEVEL ${level}` : ""}${req.headers["neon-batch-read-only"] === "true" ? " READ ONLY" : ""}`);
        try {
          const results = [];
          for (const query of body.queries) results.push(await run(client, query, arrays));
          await client.query("COMMIT");
          return { results };
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }));
    } catch (error) {
      reply(400, { ...error, message: error.message });
    }
  });
  const port = await freePort();
  await new Promise((done) => server.listen(port, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${port}`,
    async stop() {
      server.closeAllConnections();
      server.close();
      await Promise.all([...idle.values()].flat().map((client) => client.end().catch(() => {})));
    },
  };
}
