import type { Metadata } from "next";
import { NoCvFlow } from "@/components/no-cv-flow";

export const metadata: Metadata = {
  title: "Sin CV · Preguntas en español",
  description:
    "Responde tres preguntas breves en español para proponer y confirmar hechos reales sin subir un CV.",
};

export default function NoCvPage() {
  return <NoCvFlow />;
}
