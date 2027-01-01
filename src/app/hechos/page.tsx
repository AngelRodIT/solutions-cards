import type { Metadata } from "next";
import { FactsFlow } from "@/components/facts-flow";

export const metadata: Metadata = {
  title: "Hechos",
  description:
    "Confirma o edita los hechos del caso ficticio antes de practicar en inglés.",
};

export default function HechosPage() {
  return <FactsFlow />;
}
