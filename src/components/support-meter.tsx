import { getSupportLabel, getSupportMeterCount } from "@/lib/practice";
import type { SupportLevelId } from "@/lib/skills";

interface SupportMeterProps {
  readonly level: SupportLevelId;
}

export function SupportMeter({ level }: SupportMeterProps) {
  const litCount = getSupportMeterCount(level);
  const label = getSupportLabel(level);

  return (
    <span className="support-value">
      <span className="help" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <i key={index} className={index < litCount ? "on" : undefined} />
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}
