import { memo } from "react";
import type { Trail } from "../lib/api";

export const TrailRow = memo(function TrailRow({ trail, onOpen }: { trail: Trail; onOpen: (trail: Trail) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(trail)}>
        {trail.name} ({(trail.lengthMeters / 1000).toFixed(1)} km, {trail.reports} reports)
      </button>
    </li>
  );
});
