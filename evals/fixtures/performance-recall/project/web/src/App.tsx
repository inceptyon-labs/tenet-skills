import { useCallback, useState } from "react";
import type { Region, Trail } from "./lib/api";
import { useJson } from "./lib/useJson";
import { FeedList } from "./reports/FeedList";
import { Legend } from "./trails/Legend";
import { RegionTrails } from "./trails/RegionTrails";
import { TrailPage } from "./trails/TrailPage";
import { Toolbar } from "./ui/Toolbar";

export function App() {
  const { data: regions = [] } = useJson<Region[]>("/api/regions");
  const [regionId, setRegionId] = useState<number | null>(null);
  const [trail, setTrail] = useState<Trail | null>(null);
  const [legend, setLegend] = useState(false);
  const open = useCallback((next: Trail) => setTrail(next), []);
  return (
    <main>
      <Toolbar onHome={() => setTrail(null)} onLegend={() => setLegend((value) => !value)} />
      {legend && <Legend />}
      {trail ? (
        <TrailPage key={trail.id} trail={trail} />
      ) : (
        <>
          <select aria-label="Region" value={regionId ?? ""} onChange={(event) => setRegionId(Number(event.target.value))}>
            <option value="" disabled>
              Choose a region
            </option>
            {regions.map((region) => (
              <option key={region.id} value={region.id}>
                {region.name}
              </option>
            ))}
          </select>
          {regionId !== null && <RegionTrails regionId={regionId} onOpen={open} />}
          <FeedList />
        </>
      )}
    </main>
  );
}
