import type { Metadata } from "next";
import { OutcomeFlow } from "@/components/outcome-flow";

export const metadata: Metadata = {
  title: "Resultado",
  description:
    "Resumen de tus intentos escritos y fecha de tu próximo repaso.",
};

export default function ResultadoPage() {
  return <OutcomeFlow />;
}
