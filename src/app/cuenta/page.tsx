import type { Metadata } from "next";
import { AccountFlow } from "@/components/account/account-flow";
import { readBackendConfig } from "@/lib/account/server.ts";

export const metadata: Metadata = {
  title: "Cuenta",
  description: "Cuenta opcional para guardar y recuperar tu historial de práctica.",
};

export const dynamic = "force-dynamic";

export default function CuentaPage() {
  return <AccountFlow configured={readBackendConfig() !== null} />;
}
