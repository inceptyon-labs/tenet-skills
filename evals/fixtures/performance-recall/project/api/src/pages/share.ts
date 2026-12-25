import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Context } from "hono";
import { reportDetail } from "../reports/detail";

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export async function sharePage(c: Context) {
  const report = await reportDetail(Number(c.req.param("id")));
  if (!report) return c.notFound();
  const template = readFileSync(join(import.meta.dirname, "../../templates/share.html"), "utf8");
  return c.html(
    template
      .replaceAll("{{title}}", () => escape(`Trail report: ${report.condition}`))
      .replaceAll("{{id}}", String(report.id)),
  );
}
