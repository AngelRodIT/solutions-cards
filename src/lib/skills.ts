export type SkillSlug = "presentarse" | "explicar-proyecto";

export type SupportLevelId = "frase-completa" | "palabras-clave" | "sin-pistas";

export type SkillImplementationStatus = "written-available" | "planned";

export interface SupportLevel {
  readonly id: SupportLevelId;
  readonly label: string;
  readonly description: string;
}

export interface PracticeSkill {
  readonly slug: SkillSlug;
  readonly title: string;
  readonly shortSummary: string;
  readonly cardHint: string;
  readonly promptEn: string;
  readonly actionLabel: string;
  readonly focus: string;
  readonly expectedOutput: string;
  readonly implementationStatus: SkillImplementationStatus;
  readonly plannedPhase: string;
}

export const SUPPORT_LEVELS: readonly [SupportLevel, SupportLevel, SupportLevel] =
  [
    {
      id: "frase-completa",
      label: "Frase completa",
      description:
        "Guía inicial con estructura redactada en inglés para empezar sin bloqueo.",
    },
    {
      id: "palabras-clave",
      label: "Palabras clave",
      description:
        "Apoyo intermedio con términos técnicos y conectores basados en hechos confirmados.",
    },
    {
      id: "sin-pistas",
      label: "Sin pistas",
      description:
        "Respuesta autónoma para comprobar qué puedes expresar sin ayuda visible.",
    },
  ];

export const V1_SKILLS: readonly [PracticeSkill, PracticeSkill] = [
  {
    slug: "presentarse",
    title: "Presentarse",
    shortSummary:
      "Explicar quién eres, tu rol en TI y tu experiencia principal de forma clara en inglés.",
    cardHint: "Explica a qué te dedicas y desde cuándo.",
    promptEn: "Tell me about yourself.",
    actionLabel: "Practicar presentación",
    focus:
      "Convertir experiencia real confirmada en una presentación breve adaptada a un puesto o vacante.",
    expectedOutput:
      "Recorrido escrito disponible en P1 con reintento usando menos ayuda y una pregunta nueva de transferencia.",
    implementationStatus: "written-available",
    plannedPhase: "P1 (recorrido escrito disponible) y P5 (calendario completo)",
  },
  {
    slug: "explicar-proyecto",
    title: "Explicar un proyecto",
    shortSummary:
      "Describir problema, acciones propias, tecnologías usadas y resultado sin atribuir logros ajenos.",
    cardHint: "Cuenta qué cambiaste y cómo lo hiciste.",
    promptEn: "Tell me about a project you worked on.",
    actionLabel: "Practicar proyecto",
    focus:
      "Separar tus contribuciones concretas del trabajo del equipo y estructurar una explicación técnica concisa.",
    expectedOutput:
      "Práctica escrita sobre hechos confirmados conservando el contexto de ayuda utilizada y modalidad.",
    implementationStatus: "written-available",
    plannedPhase: "P1 (recorrido escrito disponible), P2 (CV PDF) y P5 (calendario completo)",
  },
];

export function findSkillBySlug(slug: string): PracticeSkill | undefined {
  return V1_SKILLS.find((skill) => skill.slug === slug);
}

export function isSkillSlug(value: unknown): value is SkillSlug {
  return value === "presentarse" || value === "explicar-proyecto";
}
