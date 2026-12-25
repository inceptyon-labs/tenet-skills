// A private copy of the project, so a run never touches the working tree and never sees a secret.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, rmSync,
  symlinkSync, utimesSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export const CACHE = process.env.TENET_PROFILE_CACHE ?? join(homedir(), ".cache/tenet-profile");
const TOOLS = { pg: "8.16.3", lighthouse: "13.9.1" };
// Left out of the copy even when they are committed. An app that needs a value gets it from config.json.
const SECRET = /(^|\/)(\.env(\..+)?|\.dev\.vars(\..+)?|.+\.(pem|p8|p12|key|keystore))$/;
const EXAMPLE = /\.(example|sample|template)$/;

export class ProfileError extends Error {}

const sha = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);

export function makeCopy(root) {
  const home = join(CACHE, `${basename(root)}-${sha(root)}`);
  const copy = join(home, "app");
  const manifest = join(home, "files.json");
  mkdirSync(copy, { recursive: true });
  const listed = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, maxBuffer: 1 << 28 })
    .toString().split("\0").filter(Boolean);
  const files = listed.filter((file) => !SECRET.test(file) || EXAMPLE.test(file));
  const before = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : [];
  const kept = new Set(files);
  for (const file of before) if (!kept.has(file)) rmSync(join(copy, file), { force: true });
  const copied = [];
  for (const file of files) {
    const from = join(root, file), to = join(copy, file);
    const stat = lstatSync(from, { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) { // deleted but not committed, or a submodule
      if (!stat) rmSync(to, { force: true });
      continue;
    }
    copied.push(file);
    const old = lstatSync(to, { throwIfNoEntry: false });
    if (old && old.size === stat.size && Math.abs(old.mtimeMs - stat.mtimeMs) < 2) continue;
    mkdirSync(dirname(to), { recursive: true });
    rmSync(to, { force: true });
    if (stat.isSymbolicLink()) {
      symlinkSync(readlinkSync(from), to);
    } else {
      copyFileSync(from, to, constants.COPYFILE_FICLONE);
      utimesSync(to, stat.atime, stat.mtime);
    }
  }
  writeFileSync(manifest, JSON.stringify(copied));
  return { home, copy, root };
}

const LOCKS = [
  ["package-lock.json", "npm ci --no-audit --no-fund"],
  ["pnpm-lock.yaml", "pnpm install --frozen-lockfile"],
  ["bun.lock", "bun install --frozen-lockfile"],
  ["bun.lockb", "bun install --frozen-lockfile"],
  ["yarn.lock", "yarn install --immutable || yarn install --frozen-lockfile"],
  ["package.json", "npm install --no-audit --no-fund"],
];

export async function install({ home, copy, root }, command) {
  // Looked up in the project: npm writes a lock file into the copy of a project that has none.
  const [lock, usual] = LOCKS.find(([file]) => existsSync(join(root, file))) ?? [];
  const run = command ?? usual;
  if (!run) return;
  const stamp = join(home, "installed");
  const want = sha(run + process.version + (lock ? readFileSync(join(root, lock), "utf8") : ""));
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === want) return;
  rmSync(stamp, { force: true });
  console.error(`installing packages in the copy: ${run}`);
  await runToEnd(run, { cwd: copy, log: join(home, "install.log") });
  writeFileSync(stamp, want);
}

export async function tool(name) {
  const dir = join(CACHE, "tools", `${name}-${TOOLS[name]}`);
  const entry = join(dir, "node_modules", name);
  if (!existsSync(join(entry, "package.json"))) {
    mkdirSync(dir, { recursive: true });
    console.error(`downloading ${name} ${TOOLS[name]} (first run only)`);
    await runToEnd(`npm install --no-audit --no-fund --ignore-scripts --prefix . ${name}@${TOOLS[name]}`,
      { cwd: dir, log: join(dir, "install.log") });
  }
  return entry;
}

// Only these variables of the shell reach the app. Tokens and database addresses set there do not.
export function cleanEnv(extra = {}, bins = []) {
  const env = { CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", TERM: "dumb" };
  for (const name of ["HOME", "USER", "LOGNAME", "SHELL", "LANG", "TMPDIR", "SSL_CERT_FILE", "CHROME_PATH"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  env.PATH = [...bins, process.env.PATH].join(":");
  return { ...env, ...extra };
}

export const canBlockNetwork = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");
const LOCAL_ONLY = '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))(allow network-outbound (remote unix-socket))';

const running = new Set();
function stop(child, signal) {
  try { process.kill(-child.pid, signal); } catch { /* already gone */ }
}
export function stopAll() {
  for (const child of running) stop(child, "SIGKILL");
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { stopAll(); process.exit(130); });
process.on("exit", stopAll);

export function start(command, { cwd, env = cleanEnv(), log, offline = false, args }) {
  const out = openSync(log, "w");
  const [file, list] = args ? [command, args] : ["/bin/sh", ["-c", command]];
  const child = offline && canBlockNetwork
    ? spawn("/usr/bin/sandbox-exec", ["-p", LOCAL_ONLY, file, ...list], { cwd, env, detached: true, stdio: ["ignore", out, out] })
    : spawn(file, list, { cwd, env, detached: true, stdio: ["ignore", out, out] });
  running.add(child);
  child.exited = new Promise((done) => {
    child.on("error", (error) => { running.delete(child); done(error.message); });
    child.on("exit", (code, signal) => { running.delete(child); done(code ?? signal); });
  });
  child.log = log;
  child.end = async (signal = "SIGTERM") => {
    stop(child, signal);
    const late = setTimeout(() => stop(child, "SIGKILL"), 5000);
    await child.exited;
    clearTimeout(late);
    stop(child, "SIGKILL"); // children the shell left behind
  };
  return child;
}

export const tail = (log, lines = 25) => readFileSync(log, "utf8").trimEnd().split("\n").slice(-lines).join("\n");

// Another run would use the same copy, ports and database folder.
export function lock(home) {
  const file = join(home, "running");
  const pid = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  let alive = false;
  try { alive = pid > 0 && process.kill(pid, 0); } catch { /* not running */ }
  if (alive) throw new ProfileError(`the profiler is already running for this project (process ${pid})`);
  writeFileSync(file, String(process.pid));
  process.on("exit", () => rmSync(file, { force: true }));
}

export async function runToEnd(command, options) {
  const child = start(command, options);
  const late = options.timeout && setTimeout(() => child.end("SIGKILL"), options.timeout);
  const code = await child.exited;
  clearTimeout(late);
  if (code !== 0) throw new ProfileError(`"${command}" failed (${code}). Last lines of ${options.log}:\n${tail(options.log)}`);
}

export function freePort(wanted) {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", () => fail(new ProfileError(`port ${wanted} is in use. Stop what is using it, or change "port" in .perf/config.json`)));
    server.listen(wanted ?? 0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

// Replaces {name} in every string of a value. Unknown names are left as they are.
export function fill(value, names) {
  if (typeof value === "string") return value.replace(/\{(\w+)\}/g, (all, name) => (name in names ? String(names[name]) : all));
  if (Array.isArray(value)) return value.map((item) => fill(item, names));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, names)]));
  return value;
}
