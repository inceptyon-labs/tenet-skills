import type { ReactNode } from "react";

function Panel({ style, children }: { style: { gap: number }; children: ReactNode }) {
  return <div style={{ display: "flex", ...style }}>{children}</div>;
}

export function Toolbar({ onHome, onLegend }: { onHome: () => void; onLegend: () => void }) {
  return (
    <Panel style={{ gap: 8 }}>
      <button type="button" onClick={() => onHome()} style={{ fontWeight: 600 }}>
        Trail reports
      </button>
      <button type="button" onClick={() => onLegend()}>
        Conditions
      </button>
    </Panel>
  );
}
