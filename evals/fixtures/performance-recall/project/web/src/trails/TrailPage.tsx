import { useState } from "react";
import { ClosureBanner } from "../alerts/ClosureBanner";
import type { Report, Trail } from "../lib/api";
import { useJson } from "../lib/useJson";
import { TrailMap } from "../map/TrailMap";
import { ConditionNotes } from "../reports/ConditionNotes";
import { Timeline } from "../reports/Timeline";

const NONE: Report[] = [];

export function TrailPage({ trail }: { trail: Trail }) {
  const { data = NONE, failed } = useJson<Report[]>(`/api/trails/${trail.id}/reports`);
  const [newestFirst, setNewestFirst] = useState(true);
  return (
    <article>
      <h1>{trail.name}</h1>
      <ClosureBanner trailId={trail.id} />
      <TrailMap trailId={trail.id} />
      {failed ? <p>Reports could not be loaded.</p> : <ConditionNotes reports={data} />}
      <button type="button" onClick={() => setNewestFirst((value) => !value)}>
        {newestFirst ? "Oldest first" : "Newest first"}
      </button>
      <Timeline reports={data} newestFirst={newestFirst} />
    </article>
  );
}
