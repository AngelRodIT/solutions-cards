import type {
  ChosenFault,
  FaultType,
  SummaryOrigin,
} from "../agent-handoff/types.ts";
import type { SkillSlug, SupportLevelId } from "../skills.ts";

export type PracticeModality = "escrito";

export type CaseId = "daniela-rios" | "custom";

export type PreparationSourceKind =
  | "none"
  | "sample-pdf"
  | "uploaded-pdf"
  | "sin-cv";

export type FactStatus = "confirmado" | "pendiente" | "descartado";

export type FactOrigin = "sample" | "cv" | "guided" | "manual";

export type AmbiguousDecision = "pendiente" | "yo" | "equipo" | "descartar";

export type ResolvedAmbiguousDecision = Exclude<AmbiguousDecision, "pendiente">;

export type TurnKind = "intento" | "reintento" | "transferencia";

export type TemplateAttributionMode = "individual" | "team" | "mixed";

export type TemplateSegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "slot"; readonly id: string; readonly labelEs: string };

export interface PracticeTemplate {
  readonly attributionMode: TemplateAttributionMode;
  readonly textEn: string;
  readonly segments: readonly TemplateSegment[];
  readonly connectorKeywordsEn: readonly string[];
}

export type Clock = () => Date;

export type AppRoute =
  | "/"
  | "/objetivo"
  | "/sin-cv"
  | "/hechos"
  | "/habilidad"
  | "/practica"
  | "/revision"
  | "/resultado"
  | "/progreso";

export interface CvPageText {
  readonly pageNumber: number;
  readonly text: string;
}

export type OmittedItemReason = "contact" | "too_short";

export interface OmittedContactItem {
  readonly text: string;
  readonly sourceRef: string;
  readonly sourcePage?: number;
  readonly reason?: OmittedItemReason;
}

export interface PracticeFact {
  readonly id: string;
  readonly text: string;
  readonly defaultText: string;
  readonly sourceRef: string;
  readonly sourcePage?: number;
  readonly sourceExcerpt: string;
  readonly origin?: FactOrigin;
  readonly status: FactStatus;
  readonly editable: boolean;
  readonly ambiguous: boolean;
  readonly attribution?: AmbiguousDecision;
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
  readonly template?: PracticeTemplate;
  readonly keywordsEn: readonly string[];
  readonly technicalKeywords?: readonly string[];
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
  readonly template?: PracticeTemplate;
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
  /** Día natural local (YYYY-MM-DD) fijado al enviar el intento. Opcional en datos previos. */
  readonly practiceDay?: string;
  readonly review: AttemptReview;
}

export const REVIEW_INTERVAL_DAYS = [1, 3, 7] as const;

export type ReviewIntervalDays = (typeof REVIEW_INTERVAL_DAYS)[number];

export type ReviewProgressionOutcome =
  | "initial"
  | "advanced"
  | "maintained_max"
  | "maintained_same_day"
  | "maintained_keywords"
  | "reset_full_sentence";

export interface NextReviewItem {
  readonly skill: SkillSlug;
  readonly dueDate: string;
  readonly scheduledAt: string;
  readonly modality: PracticeModality;
  readonly recommendedSupport: SupportLevelId;
  readonly lastAttemptId: string;
  readonly factsVersion: number;
  /** Intervalo vigente en días (1, 3 o 7). Opcional en datos guardados antes de P5. */
  readonly intervalDays?: ReviewIntervalDays;
  /** Día natural local (YYYY-MM-DD) en que se fijó el repaso. Opcional en datos previos. */
  readonly scheduledDay?: string;
  /** Regla aplicada en el último cálculo del intervalo. Opcional en datos previos. */
  readonly progression?: ReviewProgressionOutcome;
  /** Intentos ya aplicados a los repasos de esta habilidad para evitar doble aplicación. */
  readonly appliedAttemptIds?: readonly string[];
  /** Repaso migrado de la versión 1 sin el intento al que apunta. */
  readonly legacyWithoutAttempt?: boolean;
}

export interface SavedAgentFault {
  /** Identificador estable por contenido (`agente-<16 hex>`). */
  readonly id: string;
  readonly type: FaultType;
  readonly said: string;
  readonly better: string;
  readonly reason: string;
  readonly missed?: string;
  readonly factId?: string;
  readonly origin: SummaryOrigin;
  readonly savedAt: string;
  readonly savedDay: string;
  readonly modality: PracticeModality;
  readonly dueDate: string;
  readonly scheduledAt: string;
  readonly scheduledDay: string;
  readonly intervalDays: ReviewIntervalDays;
  readonly recommendedSupport: SupportLevelId;
  readonly progression: ReviewProgressionOutcome;
  readonly reviewCount: number;
  readonly lastReviewedAt?: string;
  readonly lastPracticeDay?: string;
  readonly lastMaxSupportSeen?: SupportLevelId;
  readonly lastAnswer?: string;
  readonly appliedSubmissionIds: readonly string[];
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

export type ScopeGroup = "vacancy" | "guided" | "cv";

export interface GuestPracticeState {
  /** Identifica el contenido sobre el que se teclea; cambia al reemplazarlo. */
  readonly scopes?: Readonly<Partial<Record<ScopeGroup, string>>>;
  readonly caseId: CaseId;
  readonly sourceKind: PreparationSourceKind;
  readonly personName: string;
  readonly personRole: string;
  readonly targetRole: string;
  readonly vacancyText: string;
  readonly vacancyEditedByUser: boolean;
  readonly cvFileName: string;
  readonly cvExcerpt: string;
  readonly cvPages: readonly CvPageText[];
  readonly cvTextChangedSinceProposal: boolean;
  readonly omittedContacts: readonly OmittedContactItem[];
  readonly omittedShortFragments: readonly OmittedContactItem[];
  readonly overflowFacts: readonly PracticeFact[];
  readonly guidedAnswers: readonly [string, string, string];
  readonly facts: readonly PracticeFact[];
  readonly ambiguousDecision: AmbiguousDecision;
  readonly factsVersion: number;
  readonly phrasesInvalidatedNotice: boolean;
  readonly step: PracticeStep;
  readonly attempts: readonly PracticeAttempt[];
  readonly nextReviews: Readonly<Partial<Record<SkillSlug, NextReviewItem>>>;
  /** Fallos elegidos en /agente y guardados localmente para repasar por escrito. */
  readonly agentFaults?: readonly SavedAgentFault[];
  readonly processedSubmissionIds: readonly string[];
  readonly turnCounter: number;
}

export type GuestAction =
  | { readonly type: "START_GUEST_CASE"; readonly preferredSkill?: SkillSlug }
  | {
      readonly type: "SWITCH_TO_SAMPLE_CASE";
      readonly preferredSkill?: SkillSlug;
      readonly confirmReplaceWork?: boolean;
    }
  | {
      readonly type: "UPDATE_VACANCY";
      readonly over?: string;
      readonly vacancyText: string;
    }
  | {
      readonly type: "LOAD_CV_PREPARATION";
      readonly fileName: string;
      readonly pages: readonly CvPageText[];
      readonly confirmReplaceWork?: boolean;
      readonly expectedStateToken?: string;
    }
  | {
      readonly type: "UPDATE_CV_PAGE_TEXT";
      /** Identidad del contenido sobre el que se escribió. */
      readonly over?: string;
      readonly pageNumber: number;
      readonly text: string;
    }
  | {
      readonly type: "PROPOSE_FACTS_FROM_CV";
      readonly confirmReplaceWork?: boolean;
    }
  | {
      readonly type: "UPDATE_GUIDED_ANSWER";
      readonly over?: string;
      readonly index: 0 | 1 | 2;
      readonly text: string;
    }
  | {
      readonly type: "SUBMIT_GUIDED_ANSWERS";
      readonly confirmReplaceWork?: boolean;
    }
  | {
      readonly type: "DECIDE_AMBIGUOUS_FACT";
      readonly decision: ResolvedAmbiguousDecision;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | {
      readonly type: "DECIDE_FACT_ATTRIBUTION";
      readonly factId: string;
      readonly decision: ResolvedAmbiguousDecision;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | {
      readonly type: "CONFIRM_FACT";
      readonly factId: string;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | {
      readonly type: "DISCARD_FACT";
      readonly factId: string;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | {
      readonly type: "RESTORE_FACT";
      readonly factId: string;
    }
  | {
      readonly type: "ADD_CUSTOM_FACT";
      readonly text: string;
      readonly confirmImmediately?: boolean;
      readonly sourceRef?: string;
      readonly sourcePage?: number;
      readonly origin?: FactOrigin;
    }
  | { readonly type: "PROMOTE_OVERFLOW_FACT"; readonly factId: string }
  | { readonly type: "PROMOTE_ALL_OVERFLOW_FACTS" }
  | {
      readonly type: "EDIT_FACT";
      readonly factId: string;
      readonly text: string;
      /** El hecho tal como estaba al abrir el editor. */
      readonly expectedVersion?: number;
      readonly expectedText?: string;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | { readonly type: "PROCEED_TO_SKILLS" }
  | {
      readonly type: "SELECT_SKILL";
      readonly skill: SkillSlug;
      readonly discardActiveDraft?: boolean;
      readonly abandonUnfinishedCycle?: boolean;
    }
  | {
      readonly type: "CHANGE_SUPPORT";
      readonly level: SupportLevelId;
      readonly turnId?: string;
    }
  | {
      readonly type: "UPDATE_DRAFT";
      readonly draft: string;
      readonly turnId?: string;
    }
  | {
      readonly type: "SUBMIT_ATTEMPT";
      readonly submissionId: string;
      readonly turnId?: string;
      /** La respuesta tal como se ve al enviar. */
      readonly draft?: string;
    }
  | { readonly type: "START_RETRY" }
  | { readonly type: "START_TRANSFER" }
  | { readonly type: "COMPLETE_PRACTICE" }
  | {
      readonly type: "SAVE_AGENT_FAULTS";
      readonly faults: readonly ChosenFault[];
    }
  | {
      readonly type: "RECORD_AGENT_FAULT_REVIEW";
      readonly faultId: string;
      readonly submissionId: string;
      readonly answer: string;
      readonly maxSupportSeen: SupportLevelId;
    }
  | {
      readonly type: "DELETE_AGENT_FAULT";
      readonly faultId: string;
    }
  | { readonly type: "CLEAR_AGENT_FAULTS" }
  | { readonly type: "CLEAR_ALL_DATA" };

export type InvalidTransitionReason =
  | "facts_incomplete"
  | "fact_not_found"
  | "fact_not_editable"
  | "fact_requires_attribution"
  | "empty_fact"
  | "unchanged_fact"
  | "active_draft_exists"
  | "unfinished_cycle_exists"
  | "active_work_exists"
  | "cv_text_changed"
  | "no_cv_text"
  | "empty_guided_answers"
  | "invalid_step"
  | "empty_attempt"
  | "duplicate_submission"
  | "stale_question"
  | "tutor_failed"
  | "storage_busy"
  | "fact_changed_elsewhere"
  | "content_replaced"
  | "clear_failed"
  | "save_failed"
  | "invalid_state"
  | "empty_agent_selection"
  | "invalid_agent_fault"
  | "agent_fault_not_found"
  | "agent_faults_limit";

export interface TransitionResult {
  readonly state: GuestPracticeState;
  readonly valid: boolean;
  readonly reason?: InvalidTransitionReason;
  readonly lastValidStep: PracticeStep;
}
