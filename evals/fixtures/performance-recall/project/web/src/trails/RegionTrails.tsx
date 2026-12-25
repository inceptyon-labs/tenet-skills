import { useCallback, useState } from "react";
import type { Trail } from "../lib/api";
import { useJson } from "../lib/useJson";
import { TrailRow } from "./TrailRow";

export function RegionTrails({ regionId, onOpen }: { regionId: number; onOpen: (trail: Trail) => void }) {
  const { data, failed } = useJson<Trail[]>(`/api/regions/${regionId}/trails`);
  const [opened, setOpened] = useState(0);
  const open = useCallback(
    (trail: Trail) => {
      setOpened((n) => n + 1);
      onOpen(trail);
    },
    [onOpen],
  );
  if (failed) return <p>Trails could not be loaded.</p>;
  return (
    <section>
      <p>{opened} opened</p>
      <ul>{data?.map((trail) => <TrailRow key={trail.id} trail={trail} onOpen={open} />)}</ul>
    </section>
  );
}
