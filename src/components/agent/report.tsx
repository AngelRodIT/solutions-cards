import type { DiscardedFault } from "@/lib/agent-handoff";

function describe({ problem }: DiscardedFault): string {
  switch (problem.kind) {
    case "missing":
      return `falta ${problem.fields.join(", ")}.`;
    case "unknown_type":
      return "TIPO debe ser gramática, vocabulario, claridad o pronunciación.";
    case "too_long":
      return `${problem.fields.join(", ")} es demasiado largo.`;
    default: {
      const _exhaustive: never = problem;
      return _exhaustive;
    }
  }
}

export function DiscardedList({
  discarded,
}: {
  readonly discarded: readonly DiscardedFault[];
}) {
  return (
    <ul className="evidence-list">
      {discarded.map((item) => (
        <li key={item.position}>
          Bloque {item.position}: {describe(item)}
        </li>
      ))}
    </ul>
  );
}
