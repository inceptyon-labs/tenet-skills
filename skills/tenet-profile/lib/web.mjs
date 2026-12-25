// Builds the site in the copy, serves it, and runs Lighthouse several times per page.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cleanEnv, fill, freePort, runToEnd, tool } from "./workspace.mjs";
import { startApp } from "./measure.mjs";

export async function measureWeb(web, { copy, home, names, cookie, trying }) {
  const cwd = join(copy, web.cwd ?? ".");
  // Without "serve" the API serves the site itself.
  const port = web.serve ? await freePort(web.port) : names.apiPort;
  const all = { ...names, port };
  const bins = [join(cwd, "node_modules/.bin"), join(copy, "node_modules/.bin")];
  const lighthouse = await tool("lighthouse");
  const { computeMedianRun } = await import(pathToFileURL(join(lighthouse, "core/lib/median-run.js")));
  if (web.build) {
    console.error(`building the site: ${web.build}`);
    await runToEnd(fill(web.build, all), { cwd, env: cleanEnv(fill(web.env ?? {}, all), bins), log: join(home, "build.log") });
  }
  const server = web.serve ? await startApp({ ...web, start: web.serve }, { copy, home, port, names: all, log: "site.log" }) : null;
  const runs = trying ? 1 : web.runs ?? 5, out = join(home, "lighthouse");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const pages = [];
  try {
    for (const item of web.pages) {
      const page = typeof item === "string" ? { path: item } : item;
      const name = page.name ?? page.path;
      const url = `http://${web.host ?? "localhost"}:${port}${fill(page.path, all)}`;
      const headers = join(out, "headers.json");
      writeFileSync(headers, JSON.stringify(page.login && cookie ? { cookie } : {}));
      // Fonts, analytics and ads are not loaded: a run must not count as a visit.
      const flags = ["--headless=new", ...(web.external ? [] : ['--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1"'])];
      const reports = [];
      let error;
      for (let i = 0; i < runs && !error; i++) {
        console.error(`${name}: run ${i + 1} of ${runs}`);
        const file = join(out, `${pages.length}-${i}.json`);
        try {
          await runToEnd(process.execPath, {
            args: [join(lighthouse, "cli/index.js"), url, "--only-categories=performance", "--output=json", `--output-path=${file}`,
              `--extra-headers=${headers}`, `--chrome-flags=${flags.join(" ")}`, "--quiet", "--no-enable-error-reporting", ...(web.desktop ? ["--preset=desktop"] : [])],
            cwd: out, env: cleanEnv(), log: join(out, "lighthouse.log"), timeout: 90_000,
          }).catch((failure) => { if (!existsSync(file)) throw failure; }); // now and then Chrome does not close after a good run
          const report = JSON.parse(readFileSync(file, "utf8"));
          if (report.runtimeError?.code) error = report.runtimeError.message;
          else reports.push(report);
        } catch (failure) {
          error = failure.message;
        }
      }
      if (error) { pages.push({ name, path: page.path, error }); continue; }
      const { audits, categories, finalDisplayedUrl } = computeMedianRun(reports);
      const requests = audits["network-requests"]?.details?.items ?? [];
      const scripts = requests.filter((r) => r.resourceType === "Script");
      const sum = (key) => scripts.reduce((total, r) => total + (r[key] ?? 0), 0);
      const value = (id) => audits[id]?.numericValue ?? 0;
      pages.push({
        name, path: page.path,
        landed_on: new URL(finalDisplayedUrl).pathname,
        score: Math.round(categories.performance.score * 100),
        fcp_ms: Math.round(value("first-contentful-paint")), lcp_ms: Math.round(value("largest-contentful-paint")),
        tbt_ms: Math.round(value("total-blocking-time")), cls: Math.round(value("cumulative-layout-shift") * 1000) / 1000,
        js_kb: Math.round(sum("transferSize") / 1000), js_sent_uncompressed: sum("resourceSize") > 50_000 && sum("transferSize") > sum("resourceSize") * 0.9,
        blocked_requests: requests.filter((r) => new URL(r.url).protocol.startsWith("http") && !/^(localhost|127\.0\.0\.1|.+\.localhost)$/.test(new URL(r.url).hostname)).length,
      });
    }
  } finally {
    await server?.end();
  }
  return { desktop: Boolean(web.desktop), runs, pages };
}
