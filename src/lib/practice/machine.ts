import {
  FACT_IDS,
  MAX_DRAFT_LENGTH,
  MAX_FACT_LENGTH,
  createInitialGuestState,
  resolveAmbiguousFactText,
} from "./sample-case.ts";
import { computeNextReviewDate, defaultClock } from "./schedule.ts";
import { maxSupportLevel, nextReducedSupport } from "./support.ts";
import { simulatedTextTutor, type TextTutor } from "./tutor.ts";
import type {
  ActiveAttemptStep,
  AppRoute,
  Clock,
  GuestAction,
  GuestPracticeState,
  InvalidTransitionReason,
  NextReviewItem,
  PracticeAttempt,
  PracticeFact,
  PracticeStep,
  PreparedQuestion,
  TransitionResult,
} from "./types.ts";

export interface TransitionDeps {
  readonly tutor?: TextTutor;
  readonly clock?: Clock;
}

export function getConfirmedFacts(
  facts: readonly PracticeFact[],
): readonly PracticeFact[] {
  return facts.filter(
    (fact) => fact.status === "confirmado" && fact.text.trim().length > 0,
  );
}

export function canProceedFromFacts(state: GuestPracticeState): boolean {
  return (
    state.ambiguousDecision !== "pendiente" &&
    getConfirmedFacts(state.facts).length > 0
  );
}

export function isActiveAttemptStep(
  step: PracticeStep,
): step is ActiveAttemptStep {
  return (
    step.kind === "intento" ||
    step.kind === "reintento" ||
    step.kind === "transferencia"
  );
}

export function hasActiveDraft(state: GuestPracticeState): boolean {
  return isActiveAttemptStep(state.step) && state.step.draft.trim().length > 0;
}

export function isQuestionValidForFacts(
  question: PreparedQuestion,
  facts: readonly PracticeFact[],
): boolean {
  const byId = new Map(facts.map((fact) => [fact.id, fact]));

  for (const ref of question.sourceFactVersions) {
    const current = byId.get(ref.factId);
    if (
      current === undefined ||
      current.status !== "confirmado" ||
      current.version !== ref.version
    ) {
      return false;
    }
  }

  return true;
}

function questionDependsOnFact(
  question: PreparedQuestion,
  factId: string,
): boolean {
  return question.sourceFactVersions.some((ref) => ref.factId === factId);
}

function invalid(
  state: GuestPracticeState,
  reason: InvalidTransitionReason,
): TransitionResult {
  return {
    state,
    valid: false,
    reason,
    lastValidStep: state.step,
  };
}

function valid(state: GuestPracticeState): TransitionResult {
  return {
    state,
    valid: true,
    lastValidStep: state.step,
  };
}

export function getRouteForStep(step: PracticeStep): AppRoute {
  switch (step.kind) {
    case "hechos":
      return "/hechos";
    case "pregunta":
      return "/habilidad";
    case "intento":
    case "reintento":
    case "transferencia":
      return "/practica";
    case "revision":
      return "/revision";
    case "proximo-repaso":
      return "/resultado";
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

export function resolveAccessibleRoute(
  requested: AppRoute,
  state: GuestPracticeState,
): AppRoute {
  switch (requested) {
    case "/":
    case "/hechos":
    case "/progreso":
      return requested;
    case "/habilidad":
      return canProceedFromFacts(state) ? "/habilidad" : "/hechos";
    case "/practica":
      if (!canProceedFromFacts(state)) {
        return "/hechos";
      }
      if (
        isActiveAttemptStep(state.step) &&
        isQuestionValidForFacts(state.step.question, state.facts)
      ) {
        return "/practica";
      }
      return getRouteForStep(state.step);
    case "/revision":
      if (!canProceedFromFacts(state)) {
        return "/hechos";
      }
      if (state.step.kind === "revision") {
        return "/revision";
      }
      return getRouteForStep(state.step);
    case "/resultado":
      if (state.step.kind === "proximo-repaso") {
        return "/resultado";
      }
      return getRouteForStep(state.step);
    default: {
      const _exhaustive: never = requested;
      return _exhaustive;
    }
  }
}

function shouldInvalidateStepForFactChange(
  step: PracticeStep,
  changedFactId: string,
  alwaysInvalidateAllActive: boolean,
): boolean {
  switch (step.kind) {
    case "hechos":
    case "pregunta":
    case "proximo-repaso":
      return false;
    case "intento":
    case "reintento":
    case "transferencia":
      return (
        alwaysInvalidateAllActive ||
        questionDependsOnFact(step.question, changedFactId)
      );
    case "revision":
      return true;
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

export function transitionGuestState(
  state: GuestPracticeState,
  action: GuestAction,
  deps: TransitionDeps = {},
): TransitionResult {
  const tutor = deps.tutor ?? simulatedTextTutor;
  const clock = deps.clock ?? defaultClock;

  switch (action.type) {
    case "START_GUEST_CASE": {
      if (action.preferredSkill !== undefined && !canProceedFromFacts(state)) {
        return valid({
          ...state,
          step: { kind: "hechos", preferredSkill: action.preferredSkill },
        });
      }
      return valid(state);
    }

    case "DECIDE_AMBIGUOUS_FACT": {
      if (action.decision === state.ambiguousDecision) {
        return valid(state);
      }

      const invalidated = shouldInvalidateStepForFactChange(
        state.step,
        FACT_IDS.responseTime,
        true,
      );

      if (
        invalidated &&
        hasActiveDraft(state) &&
        action.discardActiveDraft !== true
      ) {
        return invalid(state, "active_draft_exists");
      }

      const nextFactsVersion = state.factsVersion + 1;
      const nextFacts = state.facts.map((fact) => {
        if (fact.id !== FACT_IDS.responseTime) {
          return fact;
        }
        return {
          ...fact,
          text: resolveAmbiguousFactText(action.decision),
          status:
            action.decision === "descartar"
              ? ("descartado" as const)
              : ("confirmado" as const),
          version: fact.version + 1,
        };
      });

      return valid({
        ...state,
        facts: nextFacts,
        ambiguousDecision: action.decision,
        factsVersion: nextFactsVersion,
        phrasesInvalidatedNotice:
          invalidated || state.phrasesInvalidatedNotice,
        step: invalidated ? { kind: "hechos" } : state.step,
      });
    }

    case "EDIT_FACT": {
      const target = state.facts.find((fact) => fact.id === action.factId);
      if (target === undefined || !target.editable) {
        return invalid(state, "fact_not_editable");
      }

      const trimmed = action.text.trim().slice(0, MAX_FACT_LENGTH);
      if (trimmed.length === 0) {
        return invalid(state, "empty_fact");
      }

      if (trimmed === target.text.trim()) {
        return invalid(state, "unchanged_fact");
      }

      const invalidated = shouldInvalidateStepForFactChange(
        state.step,
        action.factId,
        false,
      );

      if (
        invalidated &&
        hasActiveDraft(state) &&
        action.discardActiveDraft !== true
      ) {
        return invalid(state, "active_draft_exists");
      }

      const nextFactsVersion = state.factsVersion + 1;
      const nextFacts = state.facts.map((fact) =>
        fact.id === action.factId
          ? {
              ...fact,
              text: trimmed,
              version: fact.version + 1,
            }
          : fact,
      );

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: nextFactsVersion,
        phrasesInvalidatedNotice:
          invalidated || state.phrasesInvalidatedNotice,
        step: invalidated ? { kind: "hechos" } : state.step,
      });
    }

    case "PROCEED_TO_SKILLS": {
      if (state.step.kind !== "hechos") {
        return invalid(state, "invalid_step");
      }
      if (!canProceedFromFacts(state)) {
        return invalid(state, "facts_incomplete");
      }
      const preferredSkill = state.step.preferredSkill;
      return valid({
        ...state,
        phrasesInvalidatedNotice: false,
        step:
          preferredSkill !== undefined
            ? { kind: "pregunta", preferredSkill }
            : { kind: "pregunta" },
      });
    }

    case "SELECT_SKILL": {
      if (!canProceedFromFacts(state)) {
        return invalid(state, "facts_incomplete");
      }

      if (hasActiveDraft(state) && action.discardActiveDraft !== true) {
        return invalid(state, "active_draft_exists");
      }

      const nextTurnCounter = state.turnCounter + 1;
      const question = tutor.prepareQuestion({
        skill: action.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: [],
        turnKind: "intento",
        factsVersion: state.factsVersion,
      });

      const initialSupport =
        question.fullSentenceEn.length > 0 ? "frase-completa" : "sin-pistas";

      return valid({
        ...state,
        phrasesInvalidatedNotice: false,
        turnCounter: nextTurnCounter,
        step: {
          kind: "intento",
          skill: action.skill,
          turnId: `turn-${nextTurnCounter}`,
          question,
          currentSupport: initialSupport,
          maxSupportSeen: initialSupport,
          draft: "",
        },
      });
    }

    case "CHANGE_SUPPORT": {
      if (!isActiveAttemptStep(state.step)) {
        return invalid(state, "invalid_step");
      }
      const hasGeneratedHint =
        action.level === "frase-completa"
          ? state.step.question.fullSentenceEn.length > 0
          : action.level === "palabras-clave"
            ? state.step.question.keywordsEn.length > 0
            : true;
      return valid({
        ...state,
        step: {
          ...state.step,
          currentSupport: action.level,
          maxSupportSeen: hasGeneratedHint
            ? maxSupportLevel(state.step.maxSupportSeen, action.level)
            : state.step.maxSupportSeen,
        },
      });
    }

    case "UPDATE_DRAFT": {
      if (!isActiveAttemptStep(state.step)) {
        return invalid(state, "invalid_step");
      }
      return valid({
        ...state,
        step: {
          ...state.step,
          draft: action.draft.slice(0, MAX_DRAFT_LENGTH),
        },
      });
    }

    case "SUBMIT_ATTEMPT": {
      if (!isActiveAttemptStep(state.step)) {
        return invalid(state, "invalid_step");
      }

      if (!canProceedFromFacts(state)) {
        return invalid(state, "facts_incomplete");
      }

      if (!isQuestionValidForFacts(state.step.question, state.facts)) {
        return invalid(state, "stale_question");
      }

      const submissionId = action.submissionId.trim();
      if (
        submissionId.length === 0 ||
        state.processedSubmissionIds.includes(submissionId)
      ) {
        return invalid(state, "duplicate_submission");
      }

      const trimmedDraft = state.step.draft.trim();
      if (trimmedDraft.length === 0) {
        return invalid(state, "empty_attempt");
      }

      const confirmedFacts = getConfirmedFacts(state.facts);
      const review = tutor.reviewAttempt({
        question: state.step.question,
        confirmedFacts,
        text: trimmedDraft,
        supportUsed: state.step.maxSupportSeen,
      });

      const attemptId = `attempt-${state.attempts.length + 1}-${state.step.turnId}`;
      const attempt: PracticeAttempt = {
        id: attemptId,
        submissionId,
        skill: state.step.skill,
        turnKind: state.step.kind,
        questionId: state.step.question.id,
        questionPromptEn: state.step.question.promptEn,
        modality: "escrito",
        text: trimmedDraft,
        maxSupportSeen: state.step.maxSupportSeen,
        factsVersion: state.factsVersion,
        createdAt: clock().toISOString(),
        review,
      };

      const prevCycleIds =
        state.step.kind === "intento" ? [] : state.step.cycleAttemptIds;
      const prevSeenIds =
        state.step.kind === "intento" ? [] : state.step.seenQuestionIds;

      const seenQuestionIds = prevSeenIds.includes(state.step.question.id)
        ? prevSeenIds
        : [...prevSeenIds, state.step.question.id];

      return valid({
        ...state,
        attempts: [...state.attempts, attempt],
        processedSubmissionIds: [...state.processedSubmissionIds, submissionId],
        step: {
          kind: "revision",
          skill: state.step.skill,
          fromTurn: state.step.kind,
          attempt,
          cycleAttemptIds: [...prevCycleIds, attempt.id],
          seenQuestionIds,
        },
      });
    }

    case "START_RETRY": {
      if (state.step.kind !== "revision" || state.step.fromTurn !== "intento") {
        return invalid(state, "invalid_step");
      }

      if (!canProceedFromFacts(state)) {
        return invalid(state, "facts_incomplete");
      }

      const nextTurnCounter = state.turnCounter + 1;
      const question = tutor.prepareQuestion({
        skill: state.step.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: state.step.seenQuestionIds,
        turnKind: "reintento",
        factsVersion: state.factsVersion,
      });

      const reduced = nextReducedSupport(state.step.attempt.maxSupportSeen);
      const nextSupport =
        reduced === "palabras-clave" && question.keywordsEn.length === 0
          ? "sin-pistas"
          : reduced;

      return valid({
        ...state,
        turnCounter: nextTurnCounter,
        step: {
          kind: "reintento",
          skill: state.step.skill,
          turnId: `turn-${nextTurnCounter}`,
          question,
          currentSupport: nextSupport,
          maxSupportSeen: nextSupport,
          draft: "",
          cycleAttemptIds: state.step.cycleAttemptIds,
          seenQuestionIds: state.step.seenQuestionIds,
        },
      });
    }

    case "START_TRANSFER": {
      if (
        state.step.kind !== "revision" ||
        state.step.fromTurn !== "reintento"
      ) {
        return invalid(state, "invalid_step");
      }

      if (!canProceedFromFacts(state)) {
        return invalid(state, "facts_incomplete");
      }

      const nextTurnCounter = state.turnCounter + 1;
      const question = tutor.prepareQuestion({
        skill: state.step.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: state.step.seenQuestionIds,
        turnKind: "transferencia",
        factsVersion: state.factsVersion,
      });

      return valid({
        ...state,
        turnCounter: nextTurnCounter,
        step: {
          kind: "transferencia",
          skill: state.step.skill,
          turnId: `turn-${nextTurnCounter}`,
          question,
          currentSupport: "sin-pistas",
          maxSupportSeen: "sin-pistas",
          draft: "",
          cycleAttemptIds: state.step.cycleAttemptIds,
          seenQuestionIds: state.step.seenQuestionIds,
        },
      });
    }

    case "COMPLETE_PRACTICE": {
      if (
        state.step.kind !== "revision" ||
        state.step.fromTurn !== "transferencia"
      ) {
        return invalid(state, "invalid_step");
      }

      const now = clock();
      const nextReview: NextReviewItem = {
        skill: state.step.skill,
        dueDate: computeNextReviewDate(now),
        scheduledAt: now.toISOString(),
        modality: "escrito",
        recommendedSupport: "palabras-clave",
        lastAttemptId: state.step.attempt.id,
        factsVersion: state.factsVersion,
      };

      return valid({
        ...state,
        nextReviews: {
          ...state.nextReviews,
          [state.step.skill]: nextReview,
        },
        step: {
          kind: "proximo-repaso",
          completedSkill: state.step.skill,
          cycleAttemptIds: state.step.cycleAttemptIds,
          nextReview,
        },
      });
    }

    case "CLEAR_ALL_DATA": {
      return valid(createInitialGuestState());
    }

    default: {
      const _exhaustive: never = action;
      return invalid(state, _exhaustive);
    }
  }
}
