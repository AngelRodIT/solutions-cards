import type {
  AmbiguousDecision,
  GuestPracticeState,
  PracticeFact,
} from "./types.ts";

export const FACT_IDS = {
  roleSince2021: "role-since-2021",
  paymentsMigration: "payments-migration",
  postgresIndexes: "postgres-indexes",
  responseTime: "response-time",
} as const;

export const AMBIGUOUS_FACT_SOURCE_TEXT =
  "Participé en la reducción del tiempo de respuesta.";

export const DANIELA_CASE = {
  caseId: "daniela-rios" as const,
  personName: "Daniela Ríos",
  personRole: "Desarrolladora backend",
  targetRole: "Backend Engineer, remoto",
  cvFileName: "Daniela_Ríos_CV.pdf",
  cvSourceRef: "Daniela_Ríos_CV.pdf · pág. 1",
  cvExcerpt:
    "Desde 2021 · Desarrollo backend. Migración de pagos a una API en Node.js. Índices en PostgreSQL para consultas lentas. Participé en la reducción del tiempo de respuesta.",
} as const;

export const MAX_FACT_LENGTH = 300;
export const MAX_DRAFT_LENGTH = 2000;

export function resolveAmbiguousFactText(decision: AmbiguousDecision): string {
  switch (decision) {
    case "yo":
      return "Reduje el tiempo de respuesta.";
    case "equipo":
      return "El equipo redujo el tiempo de respuesta.";
    case "descartar":
      return "";
    case "pendiente":
      return AMBIGUOUS_FACT_SOURCE_TEXT;
    default: {
      const _exhaustive: never = decision;
      return _exhaustive;
    }
  }
}

export function createInitialFacts(): readonly PracticeFact[] {
  return [
    {
      id: FACT_IDS.roleSince2021,
      text: "Trabajo como desarrolladora backend desde 2021.",
      defaultText: "Trabajo como desarrolladora backend desde 2021.",
      sourceRef: DANIELA_CASE.cvSourceRef,
      sourcePage: 1,
      sourceExcerpt: "Desde 2021 · Desarrollo backend.",
      origin: "sample",
      status: "confirmado",
      editable: true,
      ambiguous: false,
      version: 1,
    },
    {
      id: FACT_IDS.paymentsMigration,
      text: "Migré el servicio de pagos de un monolito a una API en Node.js.",
      defaultText:
        "Migré el servicio de pagos de un monolito a una API en Node.js.",
      sourceRef: DANIELA_CASE.cvSourceRef,
      sourcePage: 1,
      sourceExcerpt: "Migración de pagos a una API en Node.js.",
      origin: "sample",
      status: "confirmado",
      editable: true,
      ambiguous: false,
      version: 1,
    },
    {
      id: FACT_IDS.postgresIndexes,
      text: "Las consultas eran lentas y añadí índices en PostgreSQL.",
      defaultText: "Las consultas eran lentas y añadí índices en PostgreSQL.",
      sourceRef: DANIELA_CASE.cvSourceRef,
      sourcePage: 1,
      sourceExcerpt: "Índices en PostgreSQL para consultas lentas.",
      origin: "sample",
      status: "confirmado",
      editable: true,
      ambiguous: false,
      version: 1,
    },
    {
      id: FACT_IDS.responseTime,
      text: AMBIGUOUS_FACT_SOURCE_TEXT,
      defaultText: AMBIGUOUS_FACT_SOURCE_TEXT,
      sourceRef: DANIELA_CASE.cvSourceRef,
      sourcePage: 1,
      sourceExcerpt: AMBIGUOUS_FACT_SOURCE_TEXT,
      origin: "sample",
      status: "pendiente",
      editable: false,
      ambiguous: true,
      attribution: "pendiente",
      version: 1,
    },
  ];
}

export function createInitialGuestState(): GuestPracticeState {
  return {
    caseId: DANIELA_CASE.caseId,
    sourceKind: "sample-pdf",
    personName: DANIELA_CASE.personName,
    personRole: DANIELA_CASE.personRole,
    targetRole: DANIELA_CASE.targetRole,
    vacancyText: DANIELA_CASE.targetRole,
    vacancyEditedByUser: false,
    cvFileName: DANIELA_CASE.cvFileName,
    cvExcerpt: DANIELA_CASE.cvExcerpt,
    cvPages: [{ pageNumber: 1, text: DANIELA_CASE.cvExcerpt }],
    cvTextChangedSinceProposal: false,
    omittedContacts: [],
    omittedShortFragments: [],
    overflowFacts: [],
    guidedAnswers: ["", "", ""],
    facts: createInitialFacts(),
    ambiguousDecision: "pendiente",
    factsVersion: 1,
    phrasesInvalidatedNotice: false,
    step: { kind: "hechos" },
    attempts: [],
    nextReviews: {},
    agentFaults: [],
    processedSubmissionIds: [],
    turnCounter: 0,
  };
}

export function createEmptyGuestState(): GuestPracticeState {
  return {
    caseId: "custom",
    sourceKind: "none",
    personName: "",
    personRole: "",
    targetRole: "",
    vacancyText: "",
    vacancyEditedByUser: false,
    cvFileName: "",
    cvExcerpt: "",
    cvPages: [],
    cvTextChangedSinceProposal: false,
    omittedContacts: [],
    omittedShortFragments: [],
    overflowFacts: [],
    guidedAnswers: ["", "", ""],
    facts: [],
    ambiguousDecision: "pendiente",
    factsVersion: 1,
    phrasesInvalidatedNotice: false,
    step: { kind: "hechos" },
    attempts: [],
    nextReviews: {},
    agentFaults: [],
    processedSubmissionIds: [],
    turnCounter: 0,
  };
}
