import { useState } from "react";
import { useFeed } from "../alerts/useFeed";
import { ReportCard } from "./ReportCard";
import { useSavedView } from "./useSavedView";

export function FeedList() {
  const items = useFeed();
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  useSavedView(query, selected);
  const current = items.find((item) => item.id === selected);
  return (
    <section>
      <input aria-label="Search the feed" value={query} onChange={(event) => setQuery(event.target.value)} />
      {current && <p>{current.body}</p>}
      <ul>
        {items
          .filter((item) => item.condition.includes(query))
          .map((item) => (
            <ReportCard
              key={item.id}
              report={item}
              size={{ width: 160, height: 120 }}
              onSelect={() => setSelected(item.id)}
            />
          ))}
      </ul>
    </section>
  );
}
