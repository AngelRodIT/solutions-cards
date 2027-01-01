import type { Metadata } from "next";
import { ObjectiveFlow } from "@/components/objective-flow";

export const metadata: Metadata = {
  title: "Tu CV y puesto",
  description:
    "Sube tu CV en PDF con texto seleccionable en tu navegador, revisa el texto leído y añade la vacante o el puesto.",
};

export default function ObjectivePage() {
  return <ObjectiveFlow />;
}
