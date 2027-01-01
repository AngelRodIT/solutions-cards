interface IconProps {
  readonly className?: string;
}

export function BrandLogo() {
  return (
    <svg
      aria-hidden="true"
      width={40}
      height={40}
      viewBox="0 0 41 41"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect
        x="4"
        y="7"
        width="23"
        height="27"
        rx="5"
        transform="rotate(-12 4 7)"
        fill="#ff805d"
      />
      <path
        d="M14 9h18q5 0 5 5v14q0 5-5 5h-5l-7 6v-6h-6q-5 0-5-5V14q0-5 5-5Z"
        fill="#ffe17a"
      />
      <path d="M17 18h12m-12 7h7" />
    </svg>
  );
}

export function ArrowIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export function TickIcon() {
  return (
    <svg
      aria-hidden="true"
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle fill="#daf1e6" stroke="none" cx="12" cy="12" r="12" />
      <path stroke="#18624e" d="m6 12 4 4 8-8" />
    </svg>
  );
}

export function UserIcon() {
  return (
    <svg
      aria-hidden="true"
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21q0-8 8-8t8 8" />
    </svg>
  );
}

export function DocumentIcon() {
  return (
    <svg
      aria-hidden="true"
      width={30}
      height={30}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />
    </svg>
  );
}

export function WarnIcon() {
  return (
    <svg
      aria-hidden="true"
      width={26}
      height={26}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 4l9 16H3zM12 10v4M12 17v.5" />
    </svg>
  );
}

export function SparkStar() {
  return (
    <svg
      aria-hidden="true"
      className="spark"
      width={80}
      height={80}
      viewBox="0 0 85 85"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        fill="#ff805d"
        d="m42 1 7 25 22-15-11 25 23 6-24 7 14 23-25-14-6 25-7-25-23 14 13-23-24-7 25-7-14-23 23 14Z"
      />
    </svg>
  );
}

export type IllustrationKind =
  | "person"
  | "project"
  | "facts"
  | "practice"
  | "calendar";

interface IllustrationArtProps {
  readonly kind: IllustrationKind;
  readonly className?: string;
}

export function IllustrationArt({
  kind,
  className = "sketch",
}: IllustrationArtProps) {
  const fill = kind === "project" ? "#ffac94" : "#ffe17a";

  return (
    <svg
      aria-hidden="true"
      className={className}
      width={55}
      height={55}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g transform="rotate(-7 32 32)">
        <rect x="4" y="5" width="56" height="54" rx="17" fill={fill} stroke="none" />
        {kind === "person" && (
          <>
            <circle cx="32" cy="24" r="9" />
            <path d="M15 48q2-15 17-15t17 15" />
          </>
        )}
        {kind === "project" && (
          <path d="M13 23h38v24H13zm10 0v-7h18v7M13 32q19 7 38 0M32 32v7" />
        )}
        {kind === "facts" && (
          <path
            fill="#fffefa"
            d="M16 11h23l9 9v33H16zM39 11v10h9M23 29h17m-17 7h17m-17 7h10"
          />
        )}
        {kind === "practice" && (
          <>
            <path fill="#fffefa" d="M10 15h44v29H33L21 54V44H10z" />
            <path d="m22 30 7 7 13-14" />
          </>
        )}
        {kind === "calendar" && (
          <>
            <path
              fill="#fffefa"
              d="M11 14h42v35H11zM11 24h42M21 9v10M43 9v10"
            />
            <path d="m22 35 6 6 12-12" />
          </>
        )}
      </g>
    </svg>
  );
}
