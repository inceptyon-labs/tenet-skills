// Starts the app and sends it the configured requests, one at a time.
import { request } from "node:http";
import { join } from "node:path";
import { ProfileError, cleanEnv, fill, start, tail } from "./workspace.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
const round1 = (n) => Math.round(n * 10) / 10;

// The same query with other values, or with a longer list of values, has the same shape.
const shapeOf = (sql) => sql.replace(/'(?:[^']|'')*'/g, "?").replace(/\$\d+|\b\d+(\.\d+)?\b/g, "?").replace(/\s+/g, " ")
  .replace(/\?(\s*,\s*\?)+/g, "?").replace(/\(\?\)(\s*,\s*\(\?\))+/g, "(?)").trim();

// Where the app on a port listens. Some servers bind "localhost" to IPv6 only.
const addresses = new Map();

export function send(port, { method = "GET", path, headers = {}, body }) {
  return new Promise((done, fail) => {
    const data = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const from = performance.now();
    const req = request({
      host: addresses.get(port) ?? "127.0.0.1", port, method, path, timeout: 60_000,
      headers: { ...(data === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(data) }), ...headers },
    }, (res) => {
      const parts = [];
      res.on("data", (part) => parts.push(part));
      res.on("error", fail);
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts), ms: performance.now() - from }));
    });
    req.on("timeout", () => req.destroy(new Error("no answer within 60 s")));
    req.on("error", fail);
    req.end(data);
  });
}

export async function startApp(api, { copy, home, port, names, extraEnv = {}, log = "app.log" }) {
  const cwd = join(copy, api.cwd ?? ".");
  const bins = [join(cwd, "node_modules/.bin"), join(copy, "node_modules/.bin")];
  const env = cleanEnv({ PORT: String(port), ...fill(api.env ?? {}, names), ...extraEnv }, bins);
  const child = start(fill(api.start, names), { cwd, env, log: join(home, log), offline: !api.network });
  const until = Date.now() + (api.startTimeoutSeconds ?? 90) * 1000;
  let last = "no answer";
  for (let i = 0; ; i++) {
    addresses.set(port, i % 2 ? "::1" : "127.0.0.1");
    const res = await send(port, { path: api.ready ?? "/", headers: fill(api.headers ?? {}, names) }).catch((error) => { last = error.message; });
    if (res && res.status < 500) break;
    if (res) last = `status ${res.status}`;
    if (child.exitCode !== null || child.signalCode || Date.now() > until) {
      const log = tail(child.log, 40);
      await child.end();
      throw new ProfileError(`the app did not start: ${api.ready ?? "/"} gave "${last}". Last lines of ${child.log}:\n${log}`);
    }
    await sleep(150);
  }
  return child;
}

// Runs the login steps. Cookies are kept, and "save" reads values out of the JSON answer.
export async function login(api, port, names) {
  const saved = { ...names }, cookies = new Map();
  const headersFor = (extra) => {
    const headers = fill({ ...api.headers, ...extra }, saved);
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return headers;
  };
  for (const step of api.login ?? []) {
    const res = await send(port, { ...fill(step, saved), headers: headersFor(step.headers) });
    if (res.status >= 400) throw new ProfileError(`login step ${step.method ?? "GET"} ${step.path} answered ${res.status}: ${res.body.toString().slice(0, 300)}`);
    for (const line of res.headers["set-cookie"] ?? []) {
      const [pair] = line.split(";"), at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    for (const [name, path] of Object.entries(step.save ?? {})) {
      const value = path.split(".").reduce((node, key) => node?.[key], JSON.parse(res.body));
      if (value === undefined) throw new ProfileError(`login step ${step.path}: the answer has no "${path}"`);
      saved[name] = value;
    }
  }
  return { headersFor, saved };
}

export async function measureAll(api, port, session, database, { samples }) {
  const one = (item) => send(port, { ...fill(item, session.saved), headers: session.headersFor(item.headers) });
  const results = api.requests.map((item) => ({ name: item.name ?? item.path, method: item.method ?? "GET", path: item.path }));
  const times = results.map(() => []);
  // Every request once per round, so that a short disturbance does not hit all samples of one request.
  // Round 0 is not counted: it pays for connections and caches.
  for (let round = 0; round <= samples; round++) {
    for (const [i, item] of api.requests.entries()) {
      const result = results[i];
      if (result.error) continue;
      try {
        const res = await one(item);
        if (res.status >= 400) {
          result.error = `status ${res.status}: ${res.body.toString().slice(0, 200)}`;
          if (round) result.error += ` (after ${round} good answers${res.status === 429 ? ": the app limits requests, turn that off for the profiler" : ""})`;
        } else if (round) {
          times[i].push(res.ms);
          result.kb = round1(res.body.length / 1000);
        }
      } catch (error) {
        result.error = error.message;
      }
    }
  }
  for (const [i, result] of results.entries()) {
    if (!result.error) Object.assign(result, { ms: round1(median(times[i])), ms_worst: round1(Math.max(...times[i])) });
  }
  if (!database) return results;
  await database.record(true);
  for (const [i, item] of api.requests.entries()) {
    if (results[i].error) continue;
    await database.mark();
    await one(item);
    await sleep(20); // work the app does right after it answered
    const statements = await database.statements();
    const groups = new Map();
    for (const { text, ms, rows, scans, pairs = 0 } of statements) {
      const id = shapeOf(text);
      const group = groups.get(id) ?? { text: text.replace(/\s+/g, " ").trim().slice(0, 400), calls: 0, ms: 0, rows: 0, pairs: 0, scans: new Map() };
      groups.set(id, group);
      group.calls++;
      group.ms += ms;
      group.rows += rows;
      group.pairs += pairs;
      for (const scan of scans) {
        const key = `${scan.table} ${scan.index}`, sum = group.scans.get(key) ?? { table: scan.table, index: scan.index, read: 0, each: 0, kept: 0 };
        sum.each = Math.max(sum.each, scan.each);
        sum.read += scan.read;
        sum.kept += scan.kept;
        group.scans.set(key, sum);
      }
    }
    results[i].queries = statements.length;
    results[i].db_ms = round1(statements.reduce((sum, s) => sum + s.ms, 0));
    results[i].rows = statements.reduce((sum, s) => sum + s.rows, 0);
    results[i].statements = [...groups].map(([id, g]) => ({ id, ...g, ms: round1(g.ms), scans: [...g.scans.values()] }));
  }
  await database.record(false);
  return results;
}
