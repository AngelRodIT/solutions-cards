"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";

interface RouteHeadingProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly lang?: string;
}

let hasMountedAnyRoute = false;

export function RouteHeading({
  children,
  className,
  lang,
}: RouteHeadingProps) {
  const pathname = usePathname();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!hasMountedAnyRoute) {
      hasMountedAnyRoute = true;
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <h1 ref={headingRef} tabIndex={-1} className={className} lang={lang}>
      {children}
    </h1>
  );
}
