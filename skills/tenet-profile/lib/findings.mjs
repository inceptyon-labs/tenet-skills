// Turns two measurements of the same requests, with little and with much data, into problems.
export const LIMITS = {
  repeated_calls: 5, // one statement this many times in one request
  scan_rows: 1000, scan_kept: 0.1, // rows read, and the share of them that was used
  scan_each: 500, scan_total: 100_000, // one scan of a small table is cheap, unless it is repeated this much
  loaded_rows: 1000, // rows handed to the app
  response_kb: 100,
  row_pairs: 100_000, // compared one by one in a join
  slow_ms: 200,
  slower_ms: 50, slower: 5, // from this time on, and this many times slower with the large data
  growth: 3, // "grows": this many times more with the large data
};
const tableOf = (sql) => {
  const table = sql.match(/\b(?:from|into|update)\s+(?:"?\w+"?\.)?"?(\w+)"?/i)?.[1];
  return table ? ` on ${table}` : "";
};
const n = (value) => value.toLocaleString("en-US");

export function problemsOf(small, large) {
  const found = [];
  const add = (kind, text, extra = {}) => found.push({ kind, text, ...extra });
  const repeated = new Set((large.statements ?? []).filter((s) => s.calls >= LIMITS.repeated_calls).map((s) => s.id));
  // Rows of repeated queries are left out here: that problem has its own line.
  const loaded = (r) => (r.statements ?? []).filter((s) => !repeated.has(s.id)).reduce((sum, s) => sum + s.rows, 0);
  const grew = (key) => large[key] >= LIMITS.growth * Math.max(small[key] ?? 0, 0.1);
  for (const statement of large.statements ?? []) {
    const before = small.statements?.find((s) => s.id === statement.id)?.calls ?? 0;
    if (statement.calls >= LIMITS.repeated_calls) {
      const grows = statement.calls > before * 1.5;
      add("repeated-query", `runs one query${tableOf(statement.text)} ${n(statement.calls)} times${grows ? `, ${n(before)} with the small data` : ", the same with the small data"}`, { grows, statement: statement.text });
    }
    for (const scan of statement.scans) {
      if (scan.read >= LIMITS.scan_rows && (scan.each >= LIMITS.scan_each || scan.read >= LIMITS.scan_total) && scan.kept <= scan.read * LIMITS.scan_kept) {
        add("wide-scan", `reads ${n(scan.read)} rows of ${scan.table} to use ${n(scan.kept)}${scan.index ? ` (index ${scan.index} does not narrow it enough)` : " (used no index)"}`, { table: scan.table, statement: statement.text });
      }
    }
    if (statement.pairs >= LIMITS.row_pairs) add("slow-join", `compares ${n(statement.pairs)} pairs of rows one by one in a join`, { statement: statement.text });
  }
  if (loaded(large) >= LIMITS.loaded_rows && loaded(large) >= LIMITS.growth * loaded(small)) {
    add("rows-loaded", `loads ${n(loaded(large))} rows into the app for a ${n(large.kb)} kB answer, ${n(loaded(small))} with the small data`);
  }
  if (large.kb >= LIMITS.response_kb) add("large-response", `answers with ${n(large.kb)} kB, ${grew("kb") ? `${n(small.kb)} kB` : "about the same"} with the small data`);
  if (large.ms >= LIMITS.slow_ms || (large.ms >= LIMITS.slower_ms && large.ms >= LIMITS.slower * small.ms)) {
    const slowest = (large.statements ?? []).toSorted((a, b) => b.ms - a.ms)[0];
    add("slow", `takes ${n(large.ms)} ms, ${n(small.ms)} ms with the small data`, slowest ? { statement: slowest.text } : {});
  }
  return found;
}

export function combine(small, large) {
  return large.map((big, i) => {
    const little = small[i];
    const base = { name: big.name, method: big.method, path: big.path };
    const error = big.error ?? little.error;
    if (error) return { ...base, error };
    const pick = ({ ms, ms_worst, kb, queries, db_ms, rows }) => ({ ms, ms_worst, kb, queries, db_ms, rows });
    return { ...base, small: pick(little), large: pick(big), problems: problemsOf(little, big) };
  });
}

const cell = (text, width, right) => (right ? String(text).padStart(width) : String(text).slice(0, width).padEnd(width));

export function printApi(api, before) {
  const rows = api.requests.filter((r) => !r.error).toSorted((a, b) => b.problems.length - a.problems.length || b.large.ms - a.large.ms);
  const old = new Map((before?.requests ?? []).filter((r) => r.large).map((r) => [`${r.method} ${r.path}`, r]));
  const arrow = (a, b) => (a === undefined ? "-" : `${a} > ${b}`);
  console.log(`\n${cell("Request", 38)}${cell("ms", 16, true)}${cell("queries", 14, true)}${cell("rows", 16, true)}${cell("kB", 18, true)}   (small > large data)`);
  for (const r of rows) {
    console.log(cell(r.name, 38) + ["ms", "queries", "rows", "kb"].map((key, i) => cell(arrow(r.small[key], r.large[key]), [16, 14, 16, 18][i], true)).join(""));
    for (const problem of r.problems) console.log(`    ${problem.text}`);
    const was = old.get(`${r.method} ${r.path}`);
    if (was && (was.large.queries !== r.large.queries || Math.abs(was.large.ms - r.large.ms) > Math.max(5, was.large.ms * 0.3))) {
      console.log(`    last run: ${was.large.ms} ms, ${was.large.queries ?? "?"} queries`);
    }
  }
  for (const r of api.requests.filter((r) => r.error)) console.log(`FAILED ${r.name}: ${r.error}`);
}

export function printWeb(web, before) {
  console.log(`\nLighthouse, ${web.desktop ? "desktop" : "simulated mid-range phone on a slow connection"}, middle run of ${web.runs}`);
  console.log(`${cell("Page", 30)}${cell("score", 7, true)}${cell("first paint", 13, true)}${cell("main content", 14, true)}${cell("blocked", 10, true)}${cell("shift", 8, true)}${cell("JS kB", 8, true)}`);
  for (const page of web.pages) {
    if (page.landed_on && page.landed_on !== page.path.split("?")[0]) console.log(`note: ${page.path} ended on ${page.landed_on}, so that page was measured`);
    if (page.error) { console.log(`FAILED ${page.name}: ${page.error}`); continue; }
    console.log(cell(page.name, 30) + cell(page.score, 7, true) + cell(`${page.fcp_ms} ms`, 13, true) + cell(`${page.lcp_ms} ms`, 14, true) + cell(`${page.tbt_ms} ms`, 10, true) + cell(page.cls, 8, true) + cell(page.js_kb, 8, true));
    if (page.js_sent_uncompressed) console.log("    the JavaScript is sent without compression");
    if (page.blocked_requests) console.log(`    ${page.blocked_requests} requests to other sites were blocked, so with them the page is slower than this`);
    const was = before?.pages?.find((p) => p.name === page.name && !p.error);
    if (was) console.log(`    last run: score ${was.score}, main content ${was.lcp_ms} ms, ${was.js_kb} kB of JavaScript`);
  }
}
