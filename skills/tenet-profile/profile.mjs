#!/usr/bin/env node
// Measures an app on this machine with generated data. Reads .perf/config.json in the project.
//
//   node profile.mjs [api|web] [--try]
//   node profile.mjs --database
//   node profile.mjs --report
//
// --try checks the settings: a few calls per request on the small data, one run per page. It saves nothing.
// --database starts only the throwaway database, with the large data, and keeps it until it is stopped.
// --report runs nothing. It prints the last saved numbers as one JSON object for the Tenet report, or null.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { join } from "node:path";
import { combine, printApi, printWeb } from "./lib/findings.mjs";
import { login, measureAll, startApp } from "./lib/measure.mjs";
import { startPostgres } from "./lib/postgres.mjs";
import { startSqlite } from "./lib/sqlite.mjs";
import { ProfileError, canBlockNetwork, cleanEnv, freePort, install, lock, makeCopy, runToEnd, stopAll } from "./lib/workspace.mjs";
import { measureWeb } from "./lib/web.mjs";

const args = process.argv.slice(2);
const only = args.find((arg) => arg === "api" || arg === "web");
const trying = args.includes("--try");
const git = (...list) => execFileSync("git", list, { encoding: "utf8" }).trim();

function lastResult(dir, part, whole = false) {
  if (!existsSync(dir)) return null;
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json")).sort().reverse()) {
    const result = JSON.parse(readFileSync(join(dir, file), "utf8"));
    if (result[part]) return whole ? result : result[part];
  }
  return null;
}

// The newest saved result that has this part, with its date and the number of commits since.
function forReport(dir, part, shorten) {
  const result = lastResult(dir, part, true);
  if (!result) return null;
  let commits = null;
  try { commits = Number(git("rev-list", "--count", `${result.commit}..HEAD`)); } catch { /* the commit is gone */ }
  return { at: result.at, commits_since: commits, uncommitted_changes: result.uncommitted_changes, ...shorten(result[part]) };
}

function report(dir) {
  const api = forReport(dir, "api", ({ scales, requests }) => ({
    scales, requests: requests.length,
    failed: requests.filter((r) => r.error).map(({ name, path, error }) => ({ name, path, error })),
    slowest: requests.filter((r) => r.large).toSorted((a, b) => b.large.ms - a.large.ms).slice(0, 5)
      .map(({ name, path, small, large }) => ({ name, path, ms: [small.ms, large.ms], queries: [small.queries, large.queries] })),
    problems: requests.flatMap((r) => (r.problems ?? []).map(({ kind, text }) => ({ name: r.name, path: r.path, kind, text }))),
  }));
  const web = forReport(dir, "web", (web) => web);
  return api || web ? { api, web } : null;
}

async function runApi(api, place, { keepRunning, measure }) {
  const { copy, home, root } = place;
  const settings = api.database;
  const all = api.scales ?? [1, 10];
  const scales = trying ? all.slice(0, 1) : measure ? all : all.slice(-1);
  const cwd = join(copy, api.cwd ?? ".");
  const bins = [join(cwd, "node_modules/.bin"), join(copy, "node_modules/.bin")];
  const database = !settings ? null : settings.type === "sqlite" ? await startSqlite(home) : await startPostgres(home);
  const proxy = settings?.neonHttp ? await database.neonProxy() : null;
  const rounds = [];
  const random = randomBytes(32).toString("hex"); // for settings that must be secret and long
  let app, session, port;
  const close = async () => {
    await app?.end();
    await proxy?.stop();
    await database?.stop();
  };
  try {
    for (const [i, scale] of scales.entries()) {
      const names = { neonProxy: proxy?.url, random };
      let tables;
      if (database) {
        console.error(`filling the database, scale ${scale}`);
        const made = await database.create(`scale_${i}`, { ...settings, scale, copy, root, cwd, env: cleanEnv(api.env, bins) });
        names.databaseUrl = made.url;
        tables = made.tables;
      }
      port = await freePort(api.port);
      names.port = port;
      app = await startApp(api, { copy, home, port, names, extraEnv: database?.env });
      session = await login(api, port, names);
      if (!measure) break;
      console.error(`measuring ${api.requests.length} requests, scale ${scale}`);
      rounds.push({ scale, tables, results: await measureAll(api, port, session, database, { samples: trying ? 1 : api.samples ?? 10 }) });
      if (i < scales.length - 1 || !keepRunning) app = void (await app.end());
    }
    const cookie = session.headersFor({}).cookie;
    if (!measure) return { port, cookie, close };
    const [first, last] = [rounds[0], rounds.at(-1)];
    if (database && last.results.some((r) => !r.error) && last.results.every((r) => !r.queries)) {
      throw new ProfileError("the app answered but never used the throwaway database. Check that its database setting is {databaseUrl} and that these requests read data.");
    }
    const empty = Object.entries(last.tables ?? {}).filter(([, rows]) => !rows).map(([name]) => name);
    const result = {
      scales, database: settings ? settings.type ?? "postgres" : null, tables: last.tables, empty_tables: empty,
      requests: trying ? last.results.map(({ statements, ...rest }) => rest) : combine(first.results, last.results),
      left_out: api.leftOut ?? [],
    };
    return { result, port, cookie, close: keepRunning ? close : async () => {} };
  } catch (error) {
    keepRunning = false;
    throw error;
  } finally {
    if (!keepRunning) await close();
  }
}

async function keepDatabase(api, place) {
  const settings = api?.database;
  if (!settings || settings.type === "sqlite") throw new ProfileError("--database needs a Postgres database in the settings");
  const { copy, home, root } = place;
  if (settings.migrate) await install(place, JSON.parse(readFileSync(join(root, ".perf/config.json"), "utf8")).install);
  const cwd = join(copy, api.cwd ?? ".");
  const database = await startPostgres(home, "postgres-kept");
  const env = cleanEnv(api.env, [join(cwd, "node_modules/.bin"), join(copy, "node_modules/.bin")]);
  const { url } = await database.create("large", { ...settings, scale: (api.scales ?? [1, 10]).at(-1), copy, root, cwd, env });
  console.log(`${url}\nStop this process to remove the database.`);
  await new Promise(() => setInterval(() => {}, 60_000));
}

async function main() {
  const root = git("rev-parse", "--show-toplevel");
  process.chdir(root);
  if (args.includes("--report")) return console.log(JSON.stringify(report(join(root, ".perf/results"))));
  const file = join(root, ".perf/config.json");
  if (!existsSync(file)) throw new ProfileError("no .perf/config.json in this project");
  let config;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ProfileError(`.perf/config.json: ${error.message}`);
  }
  const { api, web } = config;
  if (!api && !web) throw new ProfileError('.perf/config.json needs an "api" or a "web" part');
  if (api && (!api.start || !api.requests?.length)) throw new ProfileError('"api" needs "start" and "requests"');
  if (web && !web.pages?.length) throw new ProfileError('"web" needs "pages"');
  if (web && !web.serve && !(api && web.usesApi)) throw new ProfileError('"web" needs "serve", or "usesApi" when the API serves the site');
  const wantWeb = web && only !== "api";
  const wantApi = api && (only !== "web" || web?.usesApi);
  if (!canBlockNetwork && api) console.error("note: this system has no sandbox-exec, so the app can reach the network");

  const place = makeCopy(root);
  if (args.includes("--database")) return keepDatabase(api, place);
  lock(place.home);
  await install(place, config.install);
  const results = join(root, ".perf/results");
  const output = { at: new Date().toISOString().slice(0, 19) + "Z", commit: git("rev-parse", "HEAD"), uncommitted_changes: git("status", "--porcelain", "--", ".", ":!.perf") !== "", machine: `${cpus()[0].model}, ${platform()} ${release()}`, node: process.version };
  const saved = join(results, `${output.at.replace(/[:T]/g, "-").slice(0, 19)}.json`);
  const save = () => {
    if (trying) return;
    mkdirSync(results, { recursive: true });
    const ignore = join(root, ".perf/.gitignore");
    if (!existsSync(ignore)) writeFileSync(ignore, "results/\n");
    writeFileSync(saved, JSON.stringify(output, null, 2) + "\n");
  };
  const before = { api: lastResult(results, "api"), web: lastResult(results, "web") };
  let session;
  try {
    if (wantApi) {
      if (api.build) {
        console.error(`building the API: ${api.build}`);
        const cwd = join(place.copy, api.cwd ?? ".");
        await runToEnd(api.build, { cwd, env: cleanEnv({}, [join(cwd, "node_modules/.bin"), join(place.copy, "node_modules/.bin")]), log: join(place.home, "api-build.log") });
      }
      session = await runApi(api, place, { keepRunning: wantWeb && web.usesApi, measure: only !== "web" });
      if (only !== "web") {
        output.api = session.result;
        if (trying) {
          for (const r of output.api.requests) console.log(r.error ? `FAILED ${r.name}: ${r.error}` : `ok ${r.name}: ${r.ms} ms, ${r.queries ?? "?"} queries, ${r.rows ?? "?"} rows, ${r.kb} kB`);
          console.log(`rows: ${JSON.stringify(output.api.tables)}`);
        } else {
          printApi(output.api, before.api);
        }
        if (output.api.empty_tables.length) console.log(`\nEmpty tables: ${output.api.empty_tables.join(", ")}`);
        save(); // before the pages, so that a problem there does not lose these numbers
      }
    }
    if (wantWeb) {
      output.web = await measureWeb(web, { ...place, names: { apiPort: session?.port }, cookie: session?.cookie, trying });
      printWeb(output.web, before.web);
      save();
    }
  } finally {
    await session?.close();
  }
  if (!trying) console.log(`\nSaved ${saved.slice(root.length + 1)}`);
}

main().then(() => process.exit(0), (error) => {
  stopAll();
  console.error(error instanceof ProfileError ? `error: ${error.message}` : error);
  process.exit(1);
});
