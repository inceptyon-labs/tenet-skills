#!/usr/bin/env node
// Measures the JavaScript in the production builds that already exist in a repository. It never
// runs a build. Prints a JSON array with one entry per app, [] when there is nothing to measure.
//
// Usage, from the project root: node bundle-size.mjs [extra-output-dir ...]
//
// Sizes are gzip in kB (1000 bytes). initial_js_kb is what a browser loads before the first page
// can run; it is null when the output does not say which files those are.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { gzipSync } from "node:zlib";

const OUTPUTS = [
  ".next", "build/client", "dist/client", ".output/public", ".svelte-kit/output/client",
  ".svelte-kit/cloudflare", "dist", "build", "out",
];
// These directories hold browser files only, so they count even without an index.html.
const BROWSER_ONLY = /(^|\/)(build\/client|dist\/client|\.output\/public|\.svelte-kit\/output\/client|\.svelte-kit\/cloudflare)$/;
const SAME_BUILD_MS = 5 * 60 * 1000;

const git = (...args) => {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};
const isFile = (path) => existsSync(path) && statSync(path).isFile();
const kb = (bytes) => Math.round(bytes / 100) / 10;

const sizes = new Map();
const gzipSize = (file) => {
  if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(file)).length);
  return sizes.get(file);
};

function scripts(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : scripts(path);
    return entry.isFile() && /\.m?js$/.test(entry.name) ? [path] : [];
  });
}

// "/base/assets/a.js" is served from <output>/assets/a.js when the app has a base path.
function resolveUrl(output, from, url) {
  const path = url.split(/[?#]/)[0];
  if (!path.startsWith("/")) {
    const file = normalize(join(from, path));
    return isFile(file) ? file : null;
  }
  const parts = path.split("/").filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const file = join(output, ...parts.slice(i));
    if (isFile(file)) return file;
  }
  return null;
}

// Adds the files a module imports statically. import("./x.js") has a parenthesis and is left out.
function withStaticImports(output, files) {
  const seen = new Set();
  const queue = [...files];
  while (queue.length) {
    const file = queue.pop();
    if (!file || seen.has(file)) continue;
    seen.add(file);
    for (const [, url] of readFileSync(file, "utf8").matchAll(/(?:\bfrom|\bimport)\s*["']((?:\.{1,2})?\/[^"']+\.m?js)["']/g)) {
      queue.push(resolveUrl(output, dirname(file), url));
    }
  }
  return [...seen];
}

function fromHtml(output, page) {
  const html = readFileSync(page, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']?([^"'\\s>]+)`, "i"))?.[1];
  const urls = [];
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\snomodule\b/i.test(tag) && attr(tag, "src")) urls.push(attr(tag, "src"));
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (attr(tag, "rel") === "modulepreload" && attr(tag, "href")) urls.push(attr(tag, "href"));
  }
  // SvelteKit starts from an inline script: import("/_app/immutable/entry/start.js").
  for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const [, url] of body.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) urls.push(url);
  }
  const external = new Set(urls.filter((url) => /^(https?:)?\/\//.test(url)));
  const local = urls.filter((url) => !external.has(url)).map((url) => resolveUrl(output, dirname(page), url));
  return { initial: withStaticImports(output, local), external: external.size };
}

function measure(app, output) {
  if (!existsSync(output) || !statSync(output).isDirectory()) return null;
  let marker = output, root = output, initial = null, external = 0, method;

  if (/(^|\/)\.next$/.test(output)) {
    marker = join(output, "BUILD_ID"); // only `next build` writes it, `next dev` does not
    const manifest = join(output, "build-manifest.json");
    if (!isFile(marker) || !isFile(manifest) || !existsSync(join(output, "static"))) return null;
    const { rootMainFiles = [], pages = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    const shared = rootMainFiles.length ? rootMainFiles : pages["/_app"] ?? [];
    initial = shared.filter((file) => /\.m?js$/.test(file)).map((file) => join(output, file)).filter(isFile);
    root = join(output, "static");
    method = "shared by every page";
  } else if (isFile(join(output, "index.html"))) {
    marker = join(output, "index.html");
    ({ initial, external } = fromHtml(output, marker));
    method = "index.html";
  } else if (existsSync(join(output, "_app/immutable/entry"))) {
    marker = join(output, "_app/immutable/entry");
    initial = withStaticImports(output, scripts(marker));
    method = "shared by every page";
  } else if (BROWSER_ONLY.test(output)) {
    method = "total only";
  } else {
    return null; // a server, a library or a command-line tool
  }

  const all = scripts(root);
  if (!all.length) return null;
  const total = (files) => kb(files.reduce((sum, file) => sum + gzipSize(file), 0));
  // A committed build has the time of the checkout on disk, so use the time of its last commit.
  const committed = git("ls-files", "--", output) && git("log", "-1", "--format=%ct", "--", output);
  const built = committed ? committed * 1000 : statSync(marker).mtimeMs;
  const built_at = new Date(built).toISOString().slice(0, 19) + "Z";
  return {
    built,
    entry: {
      app, output, built_at,
      commits_since_build: Number(git("rev-list", "--count", `--since=${built_at}`, "HEAD", "--", app)) || 0,
      method,
      initial_js_kb: initial && total(initial),
      total_js_kb: total(all),
      external_scripts: external,
      largest: all.sort((a, b) => gzipSize(b) - gzipSize(a)).slice(0, 3)
        .map((file) => ({ file: relative(output, file), kb: kb(gzipSize(file)) })),
    },
  };
}

function lastAudit() {
  try {
    return JSON.parse(readFileSync(".healthcheck/reports/performance.json", "utf8")).metrics.bundles ?? [];
  } catch {
    return [];
  }
}

// The same build measured again keeps the comparison it had, so a repeated audit does not lose it.
function previousFor(entry, last) {
  const old = last.find((bundle) => bundle.app === entry.app && bundle.method === entry.method);
  if (!old) return null;
  if (old.built_at === entry.built_at) return old.previous ?? null;
  return { built_at: old.built_at, initial_js_kb: old.initial_js_kb, total_js_kb: old.total_js_kb };
}

const extra = process.argv.slice(2).map((dir) => normalize(dir).replace(/\/$/, ""));
const apps = [...new Set(git("ls-files", "--", "package.json", "**/package.json").split("\n").filter(Boolean).map(dirname))];
const last = lastAudit();
const bundles = [];
for (const app of apps) {
  // An output directory given by hand belongs to the closest package above it.
  const own = extra.filter((dir) => apps
    .filter((other) => other === "." || dir.startsWith(other + "/"))
    .sort((a, b) => (b === "." ? 0 : b.length) - (a === "." ? 0 : a.length))[0] === app);
  const builds = [...own, ...OUTPUTS.map((dir) => join(app, dir))].map((dir) => measure(app, dir)).filter(Boolean);
  if (!builds.length) continue;
  // Take the newest build, not one left behind by an earlier bundler. Copies of one build are
  // written moments apart; the first in OUTPUTS wins, so the choice is the same on every run.
  const newest = Math.max(...builds.map((build) => build.built));
  const { entry } = builds.find((build) => newest - build.built < SAME_BUILD_MS);
  bundles.push({ ...entry, previous: previousFor(entry, last) });
}
console.log(JSON.stringify(bundles, null, 2));
