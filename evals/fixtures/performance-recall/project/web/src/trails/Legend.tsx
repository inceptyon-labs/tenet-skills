import { useState } from "react";

const CONDITIONS = [
  { name: "Clear", rank: 1 },
  { name: "Muddy", rank: 3 },
  { name: "Snow", rank: 4 },
  { name: "Fallen trees", rank: 2 },
  { name: "Closed", rank: 5 },
];

export function Legend() {
  const [active, setActive] = useState<string | null>(null);
  return (
    <ul>
      {CONDITIONS.toSorted((a, b) => a.rank - b.rank).map((item) => (
        <li key={item.name}>
          <button type="button" aria-pressed={active === item.name} onClick={() => setActive(item.name)}>
            {item.name}
          </button>
        </li>
      ))}
    </ul>
  );
}
