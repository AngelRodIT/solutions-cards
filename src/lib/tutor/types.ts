import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import type { SkillSlug, SupportLevelId } from "../skills.ts";
import type { VerifiedIdentity } from "../usage/identity.ts";
import type { ReservationResult, ReservedCall } from "../usage/service.ts";
import type { ReservationState, Units } from "../usage/store.ts";

export type FactAttribution = "yo" | "equipo";

/**
 * Lista cerrada de códigos de consejo para el siguiente turno.
 * El modelo solo elige un código; el servidor traduce a texto fijo en español.
 */
export const TUTOR_TIP_MESSAGES = Object.freeze({
  agregar_resultado: "Añade qué resultado concreto o impacto tuvo esa acción en el siguiente intento.",
  separar_equipo: "Separa con claridad tu acción individual de los logros del equipo.",
  explicar_problema: "Empieza explicando brevemente el problema o contexto antes de contar tu solución.",
  usar_pasado: "Usa verbos en pasado simple para describir acciones y proyectos ya terminados.",
  acortar_frases: "Divide tu explicación en frases más cortas y directas para ganar claridad.",
  mencionar_tecnologia: "Menciona explícitamente una herramienta o tecnología confirmada en tus hechos.",
  incluir_hecho_pendiente: "Incorpora alguno de tus hechos confirmados que todavía no mencionaste.",
  mantener_estructura: "Mantén esta estructura clara y practica decirla en voz alta con calma.",
} as const);

export type TutorTipCode = keyof typeof TUTOR_TIP_MESSAGES;

export const TUTOR_TIP_CODES: readonly TutorTipCode[] = Object.freeze(
  Object.keys(TUTOR_TIP_MESSAGES) as TutorTipCode[],
);

export interface TutorConfirmedFact {
  readonly id: string;
  readonly text: string;
  readonly attribution: FactAttribution;
}

export interface TutorReviewInput {
  readonly skill: SkillSlug;
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly supportUsed?: SupportLevelId;
}

export interface TutorCommunicatedIdea {
  readonly factId: string;
  /** Texto exacto del hecho confirmado enviado por la persona (nunca texto libre del modelo). */
  readonly idea: string;
  readonly evidenceFragment: string;
}

export type TutorCorrectionType = "gramatica" | "vocabulario";

export interface TutorCorrection {
  readonly before: string;
  readonly after: string;
  readonly reason: string;
  /** Clasificación decidida en servidor (nunca por el modelo): solo `gramatica` se aplica a `correctedAnswer`. */
  readonly tipo: TutorCorrectionType;
}

export interface TutorReview {
  readonly communicatedIdeas: readonly TutorCommunicatedIdea[];
  readonly corrections: readonly TutorCorrection[];
  /**
   * Texto escrito por la persona (ya saneado) con las correcciones de `tipo: "gramatica"`
   * únicas y no solapadas aplicadas por el servidor. Las sugerencias de `tipo: "vocabulario"`
   * nunca se aplican automáticamente. Null si no se aplicó ninguna corrección gramatical.
   */
  readonly correctedAnswer: string | null;
  /** Indica a la interfaz si hay sugerencias de vocabulario sin aplicar que la persona debe verificar. */
  readonly hasVocabularySuggestions: boolean;
  readonly nextTurnTipCode: TutorTipCode | null;
  /** Texto fijo en español traducido desde `nextTurnTipCode`, o null si el código se omitió. */
  readonly nextTurnTip: string | null;
  readonly tipOmitted: boolean;
}

export interface TutorConfig {
  readonly region: string;
  readonly modelId: string;
}

export type ValidationIssueCode =
  | "invalid_json"
  | "invalid_schema"
  | "unknown_key"
  | "invalid_field"
  | "correction_quote_not_literal"
  | "correction_noop"
  | "correction_invented_metric"
  | "correction_invented_entity"
  | "correction_adds_ungrounded_facts"
  | "correction_negation_flip"
  | "correction_subject_change"
  | "correction_team_attribution_violation"
  | "correction_scope_or_role_change"
  | "correction_vocabulary_too_long"
  | "correction_vocabulary_limit"
  | "idea_unknown_fact"
  | "idea_duplicate_fact"
  | "idea_evidence_not_literal"
  | "idea_empty_evidence"
  | "idea_fact_mismatch"
  | "idea_negated_in_clause"
  | "idea_non_completed_infinitive_or_modal"
  | "idea_third_party_subject"
  | "idea_attribution_mismatch"
  | "unknown_tip_code"
  | "disallowed_visible_content"
  | "prompt_injection_artifact";

export interface ValidationIssue {
  readonly code: ValidationIssueCode;
  readonly path: string;
  readonly detail: string;
}

export type ModelValidationResult =
  | {
      readonly ok: true;
      readonly hasUsefulContent: boolean;
      readonly review: TutorReview;
      readonly discardedIssues: readonly ValidationIssue[];
    }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export interface TutorProviderInvokeInput {
  readonly commandInput: ConverseCommandInput;
  readonly reserved: ReservedCall;
  readonly signal: AbortSignal;
}

export interface TutorProviderInvokeOutput {
  readonly rawText: string;
  readonly stopReason?: string;
  readonly units: Units;
  readonly latencyMs: number;
}

export interface FakeTutorModelProvider {
  readonly mode: "fake";
  invoke(input: TutorProviderInvokeInput): Promise<TutorProviderInvokeOutput>;
}

export interface BedrockTutorModelProvider {
  readonly mode: "bedrock";
  invoke(input: TutorProviderInvokeInput): Promise<TutorProviderInvokeOutput>;
}

export type TutorModelProvider = FakeTutorModelProvider | BedrockTutorModelProvider;

/** Solo metadatos operativos: nunca hechos, respuestas, preguntas, texto del modelo ni identidad. */
export interface TutorLogEntry {
  readonly event: "review_completed" | "review_retry" | "review_failed" | "review_denied";
  readonly skill: SkillSlug;
  readonly providerMode: "bedrock" | "fake";
  readonly attempts: number;
  readonly status: string;
  readonly latencyMs?: number;
}

export interface TutorUsageGateway {
  withReservation<T>(
    request: {
      identity: VerifiedIdentity;
      operation: string;
      idempotencyKey: string;
      provider: string;
      region: string;
      model: string;
      maxUnits: Units;
      timeoutMs?: number;
    },
    call: (context: {
      signal: AbortSignal;
      request: ReservedCall;
      reservedMicroUsd: number;
    }) => Promise<{ value: T; units: Units }>,
  ): Promise<ReservationResult<T>>;
}

export interface TutorReviewCallOptions {
  readonly identity: VerifiedIdentity;
  readonly idempotencyKey: string;
  readonly input: TutorReviewInput;
}

export type TutorReviewResult =
  | {
      readonly ok: true;
      /** `revisada` cuando queda contenido útil verificable; `sin_contenido` si no quedó nada útil (sin reintento). */
      readonly status: "revisada" | "sin_contenido";
      readonly providerMode: "bedrock" | "fake";
      readonly review: TutorReview;
      readonly discardedIssues: readonly ValidationIssue[];
      readonly attempts: number;
      readonly reservationId: string;
      readonly settlement: "reconciled" | "pending" | "reserved";
      readonly costMicroUsd: number | null;
      readonly usage: Units;
      readonly latencyMs: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | "not_configured"
        | "invalid_input"
        | "tariff_unverified"
        | "quota_exceeded"
        | "duplicate_request"
        | "storage_unavailable"
        | "provider_rejected"
        | "provider_unknown"
        | "invalid_model_output";
      readonly reason: string;
      readonly providerMode: "bedrock" | "fake";
      readonly attempts: number;
      readonly reservationId?: string;
      readonly reservationState?: ReservationState;
      readonly settlement?: "reconciled" | "pending" | "reserved" | "released";
      readonly lateSettlement?: Promise<"reconciled" | "pending" | "reserved">;
      readonly validationIssues?: readonly ValidationIssue[];
      readonly usage?: Units;
      readonly latencyMs?: number;
    };
