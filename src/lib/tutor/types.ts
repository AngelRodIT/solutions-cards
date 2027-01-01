import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import type { SkillSlug, SupportLevelId } from "../skills.ts";
import type { VerifiedIdentity } from "../usage/identity.ts";
import type { ReservationResult, ReservedCall } from "../usage/service.ts";
import type { ReservationState, Units } from "../usage/store.ts";

export type FactAttribution = "yo" | "equipo";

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

export interface TutorCorrection {
  readonly before: string;
  readonly after: string;
  readonly reason: string;
}

export interface TutorReview {
  readonly communicatedIdeas: readonly TutorCommunicatedIdea[];
  readonly corrections: readonly TutorCorrection[];
  /** Null cuando la frase de referencia se omitió por no poderse verificar; la UI usa la plantilla de la app. */
  readonly referenceSentenceEn: string | null;
  readonly referenceFactIds: readonly string[];
  /** Indica explícitamente que la frase de referencia se omitió para que la interfaz use la plantilla de la app. */
  readonly referenceOmitted: boolean;
  /** Null cuando el consejo se omitió por contener contenido dudoso o prohibido. */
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
  | "correction_team_attribution_violation"
  | "idea_unknown_fact"
  | "idea_duplicate_fact"
  | "idea_evidence_not_literal"
  | "idea_empty_evidence"
  | "idea_fact_mismatch"
  | "idea_negated_in_clause"
  | "idea_hypothetical_or_intent"
  | "idea_third_party_subject"
  | "idea_attribution_mismatch"
  | "reference_unknown_fact"
  | "reference_duplicate_fact"
  | "reference_missing_fact_link"
  | "reference_invented_metric"
  | "reference_invented_entity"
  | "reference_ungrounded_clause"
  | "reference_team_attribution_violation"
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
    call: (context: { signal: AbortSignal; request: ReservedCall }) => Promise<{ value: T; units: Units }>,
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
