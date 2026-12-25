import { useMemo, useState } from "react";
import type { Report } from "../lib/api";
import { ago } from "../lib/dates";

export function Timeline({ reports, newestFirst }: { reports: Report[]; newestFirst: boolean }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const ordered = useMemo(
    () => reports.toSorted((a, b) => (newestFirst ? 1 : -1) * b.createdAt.localeCompare(a.createdAt)),
    [reports, newestFirst],
  );
  return (
    <ol>
      {ordered.slice(0, 20).map((report) => (
        <li key={report.id}>
          <button type="button" onClick={() => setOpenId(report.id)}>
            {ago(report.createdAt)}: {report.condition}
          </button>
          {openId === report.id && <p>{report.body}</p>}
        </li>
      ))}
    </ol>
  );
}
