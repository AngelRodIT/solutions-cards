import type { Metadata } from "next";
import { SkillsFlow } from "@/components/skills-flow";

export const metadata: Metadata = {
  title: "Elegir práctica",
  description:
    "Elige entre presentarse o explicar un proyecto para practicar por texto con tus hechos confirmados.",
};

export default function HabilidadPage() {
  return <SkillsFlow />;
}
