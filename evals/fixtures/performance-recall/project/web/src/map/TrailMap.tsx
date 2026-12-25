import { useCallback, useState } from "react";
import { useWindowWidth } from "./useWindowWidth";
import { useZoomKeys } from "./useZoomKeys";

export function TrailMap({ trailId }: { trailId: number }) {
  const width = Math.min(useWindowWidth(), 960);
  const [zoom, setZoom] = useState(12);
  const step = useCallback((by: 1 | -1) => setZoom((z) => Math.min(18, Math.max(6, z + by))), []);
  useZoomKeys(step);
  return <img src={`/tiles/trail/${trailId}/${zoom}.png`} width={width} height={320} alt="Map of the trail" />;
}
