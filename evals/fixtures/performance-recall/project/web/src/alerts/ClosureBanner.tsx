import { useEffect, useState } from "react";
import { getJson, type Report } from "../lib/api";

export function ClosureBanner({ trailId }: { trailId: number }) {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let current = true;
    const check = async () => {
      const reports = await getJson<Report[]>(`/api/trails/${trailId}/gallery`).catch(() => []);
      if (current) setClosed(reports[0]?.condition === "closed");
    };
    void check();
    setInterval(check, 30_000);
    return () => {
      current = false;
    };
  }, [trailId]);
  return closed ? <p role="alert">This trail is reported closed.</p> : null;
}
