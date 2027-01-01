import type { SkillSlug, SupportLevelId } from "../skills.ts";

export type PracticeModality = "escrito";

export type FactStatus = "confirmado" | "pendiente" | "descartado";

export type AmbiguousDecision = "pendiente" | "yo" | "equipo" | "descartar";

export type ResolvedAmbiguousDecision = Exclude<AmbiguousDecision, "pendiente">;

export type TurnKind = "intento" | "reintento" | "transferencia";

export type Clock = () => Date;

export type AppRoute =
  | "/"
  | "/hechos"
  | "/habilidad"
  | "/practica"
  | "/revision"
  | "/resultado"
  | "/progreso";

export interface PracticeFact {
  readonly id: string;
  readonly text: string;
  readonly defaultText: string;
  readonly sourceRef: string;
  readonly status: FactStatus;
  readonly editable: boolean;
  readonly ambiguous: boolean;
  readonly version: number;
}

export interface FactVersionRef {
  readonly factId: string;
  readonly version: number;
}

export interface PreparedQuestion {
  readonly id: string;
  readonly skill: SkillSlug;
  readonly turnKind: TurnKind;
  readonly intent: string;
  readonly promptEn: string;
  readonly promptEs: string;
  readonly expectedIdeas: readonly string[];
  readonly fullSentenceEn: string;
  readonly keywordsEn: readonly string[];
  readonly untranslatedFacts: readonly string[];
  readonly factsVersion: number;
  readonly sourceFactVersions: readonly FactVersionRef[];
}

export interface AttemptCorrection {
  readonly before: string;
  readonly after: string;
  readonly reason: string;
}

export interface CommunicatedIdea {
  readonly idea: string;
  readonly evidenceFragment: string;
}

export interface AttemptReview {
  readonly tutorMode: "simulated" | "bedrock";
  readonly disclaimer: string;
  readonly outcomeKind: "corrections_found" | "reference_comparison";
  readonly originalText: string;
  readonly communicatedIdeas: readonly CommunicatedIdea[];
  readonly corrections: readonly AttemptCorrection[];
  readonly referenceSentenceEn: string;
  readonly untranslatedFacts: readonly string[];
  readonly nextTurnTip: string;
}

export interface PracticeAttempt {
  readonly id: string;
  readonly submissionId: string;
  readonly skill: SkillSlug;
  readonly turnKind: TurnKind;
  readonly questionId: string;
  readonly questionPromptEn: string;
  readonly modality: PracticeModality;
  readonly text: string;
  readonly maxSupportSeen: SupportLevelId;
  readonly factsVersion: number;
  readonly createdAt: string;
  readonly review: AttemptReview;
}

export interface NextReviewItem {
  readonly skill: SkillSlug;
  readonly dueDate: string;
  readonly scheduledAt: string;
  readonly modality: PracticeModality;
  readonly recommendedSupport: SupportLevelId;
  readonly lastAttemptId: string;
  readonly factsVersion: number;
}

export interface HechosStep {
  readonly kind: "hechos";
  readonly preferredSkill?: SkillSlug;
}

export interface PreguntaStep {
  readonly kind: "pregunta";
  readonly preferredSkill?: SkillSlug;
}

export interface IntentoStep {
  readonly kind: "intento";
  readonly skill: SkillSlug;
  readonly turnId: string;
  readonly question: PreparedQuestion;
  readonly currentSupport: SupportLevelId;
  readonly maxSupportSeen: SupportLevelId;
  readonly draft: string;
}

export interface RevisionStep {
  readonly kind: "revision";
  readonly skill: SkillSlug;
  readonly fromTurn: TurnKind;
  readonly attempt: PracticeAttempt;
  readonly cycleAttemptIds: readonly string[];
  readonly seenQuestionIds: readonly string[];
}

export interface ReintentoStep {
  readonly kind: "reintento";
  readonly skill: SkillSlug;
  readonly turnId: string;
  readonly question: PreparedQuestion;
  readonly currentSupport: SupportLevelId;
  readonly maxSupportSeen: SupportLevelId;
  readonly draft: string;
  readonly cycleAttemptIds: readonly string[];
  readonly seenQuestionIds: readonly string[];
}

export interface TransferenciaStep {
  readonly kind: "transferencia";
  readonly skill: SkillSlug;
  readonly turnId: string;
  readonly question: PreparedQuestion;
  readonly currentSupport: SupportLevelId;
  readonly maxSupportSeen: SupportLevelId;
  readonly draft: string;
  readonly cycleAttemptIds: readonly string[];
  readonly seenQuestionIds: readonly string[];
}

export interface ProximoRepasoStep {
  readonly kind: "proximo-repaso";
  readonly completedSkill: SkillSlug;
  readonly cycleAttemptIds: readonly string[];
  readonly nextReview: NextReviewItem;
}

export type ActiveAttemptStep =
  | IntentoStep
  | ReintentoStep
  | TransferenciaStep;

export type PracticeStep =
  | HechosStep
  | PreguntaStep
  | IntentoStep
  | RevisionStep
  | ReintentoStep
  | TransferenciaStep
  | ProximoRepasoStep;

export interface GuestPracticeState {
  readonly caseId: "daniela-rios";
  readonly personName: string;
  readonly personRole: string;
  readonly targetRole: string;
  readonly cvFileName: string;
  readonly cvExcerpt: string;
  readonly facts: readonly PracticeFact[];
  readonly ambiguousDecision: AmbiguousDecision;
  readonly factsVersion: number;
  readonly phrasesInvalidatedNotice: boolean;
  readonly step: PracticeStep;
  readonly attempts: readonly PracticeAttempt[];
  readonly nextReviews: Readonly<Partial<Record<SkillSlug, NextReviewItem>>>;
  readonly processedSubmissionIds: readonly string[];
  readonly turnCounter: number;
}

export type GuestAction =
  | { readonly type: "START_GUEST_CASE"; readonly preferredSkill?: SkillSlug }
  | {
      readonly type: "DECIDE_AMBIGUOUS_FACT";
      readonly decision: ResolvedAmbiguousDecision;
      readonly discardActiveDraft?: boolean;
    }
  | {
      readonly type: "EDIT_FACT";
      readonly factId: string;
      readonly text: string;
      readonly discardActiveDraft?: boolean;
    }
  | { readonly type: "PROCEED_TO_SKILLS" }
  | {
      readonly type: "SELECT_SKILL";
      readonly skill: SkillSlug;
      readonly discardActiveDraft?: boolean;
    }
  | { readonly type: "CHANGE_SUPPORT"; readonly level: SupportLevelId }
  | { readonly type: "UPDATE_DRAFT"; readonly draft: string }
  | { readonly type: "SUBMIT_ATTEMPT"; readonly submissionId: string }
  | { readonly type: "START_RETRY" }
  | { readonly type: "START_TRANSFER" }
  | { readonly type: "COMPLETE_PRACTICE" }
  | { readonly type: "CLEAR_ALL_DATA" };

export type InvalidTransitionReason =
  | "facts_incomplete"
  | "fact_not_editable"
  | "empty_fact"
  | "unchanged_fact"
  | "active_draft_exists"
  | "invalid_step"
  | "empty_attempt"
  | "duplicate_submission"
  | "stale_question";

export interface TransitionResult {
  readonly state: GuestPracticeState;
  readonly valid: boolean;
  readonly reason?: InvalidTransitionReason;
  readonly lastValidStep: PracticeStep;
}
