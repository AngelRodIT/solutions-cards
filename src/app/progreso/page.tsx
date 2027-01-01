import type { Metadata } from "next";
import { ProgressFlow } from "@/components/progress-flow";

export const metadata: Metadata = {
  title: "Progreso",
  description:
    "Consulta tus próximos repasos, historial de práctica escrita y borrado de datos locales.",
};

export default function ProgresoPage() {
  return <ProgressFlow />;
}
