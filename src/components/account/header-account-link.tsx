"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { UserIcon } from "@/components/icons";
import {
  ACCOUNT_SESSION_CHANNEL,
  accountSessionStore,
} from "@/lib/account/session.ts";
import styles from "./account.module.css";

const SERVER_SNAPSHOT = null;

export function HeaderAccountLink() {
  const pathname = usePathname();
  const account = useSyncExternalStore(
    accountSessionStore.subscribe,
    accountSessionStore.getSnapshot,
    () => SERVER_SNAPSHOT,
  );

  useEffect(() => {
    void accountSessionStore.refresh();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void accountSessionStore.refresh();
      }
    };
    const onFocus = () => {
      void accountSessionStore.refresh();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(ACCOUNT_SESSION_CHANNEL);
        channel.onmessage = () => {
          void accountSessionStore.refresh(true);
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      channel?.close();
    };
  }, []);

  const isCurrent = pathname === "/cuenta";
  const label = account ? account.correo : "Sin cuenta";

  return (
    <Link
      className={`guest ${styles.headerLink}${account ? ` ${styles.headerSignedIn}` : ""}`}
      href="/cuenta"
      aria-current={isCurrent ? "page" : undefined}
      title={account ? `Cuenta: ${account.correo}` : "Cuenta opcional"}
    >
      <UserIcon />
      <span className={styles.headerLabel}>{label}</span>
    </Link>
  );
}
