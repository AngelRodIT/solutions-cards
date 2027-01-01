import type { Metadata } from "next";
import { AgentFlow } from "@/components/agent/agent-flow";

export const metadata: Metadata = {
  title: "Tu agente",
  description:
    "Prepara un mensaje para tu agente de IA y elige qué fallos de su resumen quieres practicar.",
};

export default function AgentePage() {
  return <AgentFlow />;
}
