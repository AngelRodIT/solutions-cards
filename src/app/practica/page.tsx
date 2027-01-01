import type { Metadata } from "next";
import { PracticeFlow } from "@/components/practice-flow";

export const metadata: Metadata = {
  title: "Práctica escrita",
  description:
    "Responde en inglés por escrito eligiendo tu nivel de apoyo: frase completa, palabras clave o sin pistas.",
};

export default function PracticaPage() {
  return <PracticeFlow />;
}
