import { useState } from "react";
import type { Report } from "../lib/api";
import { countBy, label } from "../lib/conditions";

export function ConditionNotes({ reports }: { reports: Report[] }) {
  const [note, setNote] = useState("");
  const words = reports.flatMap((report) => report.body.toLowerCase().split(/\W+/)).filter((word) => word.length > 4);
  const common = Object.entries(countBy(words, (word) => word)).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return (
    <section>
      <ul>
        {common.map(([word, times]) => (
          <li key={word}>
            {label(word)} ({times})
          </li>
        ))}
      </ul>
      <label>
        Your note
        <textarea value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
    </section>
  );
}
