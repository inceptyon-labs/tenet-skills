import { memo } from "react";
import type { FeedItem } from "../lib/api";
import { ago } from "../lib/dates";

type Props = { report: FeedItem; size: { width: number; height: number }; onSelect: () => void };

export const ReportCard = memo(function ReportCard({ report, size, onSelect }: Props) {
  return (
    <li>
      {report.coverUrl && <img src={report.coverUrl} alt="" loading="lazy" {...size} />}
      <button type="button" onClick={onSelect}>
        {report.condition}, {ago(report.createdAt)}
      </button>
    </li>
  );
});
