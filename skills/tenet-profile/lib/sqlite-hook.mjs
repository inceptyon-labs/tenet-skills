// Loaded into the app with NODE_OPTIONS. Writes one line per SQLite statement while the profiler asks for it.
import { appendFileSync, existsSync } from "node:fs";
import Module from "node:module";

const out = process.env.TENET_PROFILE_STATEMENTS;
const recording = () => existsSync(`${out}.on`);
const plans = new Map();

function wrap(Statement, sourceOf, explain) {
  for (const name of ["run", "get", "all", "iterate"]) {
    const original = Statement.prototype[name];
    Statement.prototype[name] = function (...args) {
      if (!recording()) return original.apply(this, args);
      const from = performance.now();
      let result = original.apply(this, args);
      if (name === "iterate") result = [...result];
      const ms = performance.now() - from;
      const sql = sourceOf(this);
      if (/^\s*explain\b/i.test(sql)) return result;
      if (!plans.has(sql)) {
        let plan = [];
        try { plan = explain(this, sql, args).map((row) => row.detail); } catch { /* DDL and PRAGMA have no plan */ }
        plans.set(sql, plan);
      }
      const rows = name === "run" ? 0 : name === "get" ? Number(result !== undefined) : result.length;
      appendFileSync(out, JSON.stringify({ sql, ms, rows, plan: plans.get(sql) }) + "\n");
      return name === "iterate" ? result[Symbol.iterator]() : result;
    };
    Statement.prototype[name].original = original;
  }
}

if (out) {
  const builtin = process.getBuiltinModule("node:sqlite");
  if (builtin) {
    const { DatabaseSync, StatementSync } = builtin;
    const owner = new WeakMap();
    const prepare = DatabaseSync.prototype.prepare;
    DatabaseSync.prototype.prepare = function (...args) {
      const statement = prepare.apply(this, args);
      owner.set(statement, this);
      return statement;
    };
    wrap(StatementSync, (s) => s.sourceSQL, (s, sql, args) => {
      const plan = prepare.call(owner.get(s), `EXPLAIN QUERY PLAN ${sql}`);
      return StatementSync.prototype.all.original.apply(plan, args);
    });
  }
  // better-sqlite3 has no exported Statement class, so take it from the first prepared statement.
  const load = Module._extensions[".js"];
  Module._extensions[".js"] = function (module, file) {
    load.apply(this, arguments);
    if (!/[\\/]better-sqlite3[\\/]lib[\\/]index\.js$/.test(file)) return;
    const prepare = module.exports.prototype.prepare;
    let wrapped = false;
    module.exports.prototype.prepare = function (...args) {
      const statement = prepare.apply(this, args);
      if (!wrapped) {
        wrapped = true;
        const { constructor: Statement } = statement;
        wrap(Statement, (s) => s.source, (s, sql, values) => Statement.prototype.all.original.apply(prepare.call(s.database, `EXPLAIN QUERY PLAN ${sql}`), values));
      }
      return statement;
    };
  };
}
