import {
  MAX_REASON_LENGTH,
  MAX_SAVED_AGENT_FAULTS,
  MAX_SENTENCE_LENGTH,
} from "../agent-handoff/limits.ts";
import {
  isAgentFaultId,
  isFaultType,
  isSummaryOrigin,
} from "../agent-handoff/practice.ts";
import {
  detectCollaborationCue,
  proposeFactsFromCvPagesWithMeta,
  proposeFactsFromGuidedAnswersWithMeta,
} from "../cv/facts.ts";
import {
  MAX_CV_PAGES,
  MAX_CV_TEXT_LENGTH,
  MAX_GUIDED_ANSWER_LENGTH,
} from "../cv/limits.ts";
import {
  deriveTargetRoleLabel,
  normalizeVacancyText,
  sanitizeDisplayFileName,
} from "../cv/validation.ts";
import {
  DANIELA_CASE,
  FACT_IDS,
  MAX_DRAFT_LENGTH,
  MAX_FACT_LENGTH,
  createEmptyGuestState,
  createInitialGuestState,
  resolveAmbiguousFactText,
} from "./sample-case.ts";
import {
  applyAgentFaultReview,
  applyReviewAttempt,
  createSavedAgentFault,
  defaultClock,
  toLocalIsoDate,
} from "./schedule.ts";
import {
  isSupportLevelId,
  maxSupportLevel,
  nextReducedSupport,
} from "./support.ts";
import { simulatedTextTutor, type TextTutor } from "./tutor.ts";
import type { SkillSlug, SupportLevelId } from "../skills.ts";
import type {
  ActiveAttemptStep,
  AppRoute,
  Clock,
  CvPageText,
  FactOrigin,
  GuestAction,
  GuestPracticeState,
  InvalidTransitionReason,
  PracticeAttempt,
  PracticeFact,
  PracticeStep,
  PreparedQuestion,
  ScopeGroup,
  TransitionResult,
} from "./types.ts";

export interface TransitionDeps {
  readonly tutor?: TextTutor;
  readonly clock?: Clock;
}

/** Identificador que no se repite entre preparaciones ni entre pestañas. */
export function freshId(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, "0");
}

export function freshScopes(
  state: GuestPracticeState,
  replaced: readonly ScopeGroup[],
): NonNullable<GuestPracticeState["scopes"]> {
  return {
    ...state.scopes,
    ...Object.fromEntries(replaced.map((group) => [group, freshId()])),
  };
}

/** Qué CV, vacante o respuestas hay ahora; cambia cuando se reemplazan. */
export function contentIdentity(
  state: GuestPracticeState,
  group: ScopeGroup,
): string {
  return state.scopes?.[group] ?? "initial";
}

function writesOverReplaced(
  state: GuestPracticeState,
  group: ScopeGroup,
  over: string | undefined,
): boolean {
  return over !== undefined && over !== contentIdentity(state, group);
}

function isImportablePage(page: number | undefined): page is number {
  return (
    page !== undefined &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= MAX_CV_PAGES
  );
}

export function getConfirmedFacts(
  facts: readonly PracticeFact[],
): readonly PracticeFact[] {
  return facts.filter(
    (fact) => fact.status === "confirmado" && fact.text.trim().length > 0,
  );
}

export function canProceedFromFacts(state: GuestPracticeState): boolean {
  if (state.caseId === "daniela-rios") {
    return (
      state.ambiguousDecision !== "pendiente" &&
      getConfirmedFacts(state.facts).length > 0
    );
  }
  return getConfirmedFacts(state.facts).length > 0;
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

export interface UnfinishedCycleInfo {
  readonly kind: "draft" | "revision" | "reintento" | "transferencia";
  readonly skill: SkillSlug;
  readonly hasDraft: boolean;
  readonly pendingSummaryEs: string;
}

/**
 * Detecta si existe un ciclo de práctica a medias: un borrador escrito sin enviar,
 * una revisión con pasos pendientes (reintento, pregunta nueva o cierre de resultado),
 * o un turno de reintento / pregunta nueva aún sin completar.
 */
export function getUnfinishedCycleInfo(
  state: GuestPracticeState,
): UnfinishedCycleInfo | null {
  const draft = hasActiveDraft(state);

  switch (state.step.kind) {
    case "hechos":
    case "pregunta":
    case "proximo-repaso":
      return null;
    case "intento":
      if (!draft) {
        return null;
      }
      return {
        kind: "draft",
        skill: state.step.skill,
        hasDraft: true,
        pendingSummaryEs:
          "Tienes un borrador sin enviar en el primer intento.",
      };
    case "revision":
      return {
        kind: "revision",
        skill: state.step.skill,
        hasDraft: false,
        pendingSummaryEs:
          state.step.fromTurn === "intento"
            ? "Te faltan el reintento y la pregunta nueva de este ciclo (el intento enviado se conserva)."
            : state.step.fromTurn === "reintento"
              ? "Te falta la pregunta nueva de este ciclo (los intentos enviados se conservan)."
              : "Te falta ver el resultado para cerrar este ciclo y programar el próximo repaso (los intentos enviados se conservan).",
      };
    case "reintento":
      return {
        kind: "reintento",
        skill: state.step.skill,
        hasDraft: draft,
        pendingSummaryEs: draft
          ? "Tienes un borrador sin enviar en el reintento y aún falta la pregunta nueva (el intento anterior se conserva)."
          : "Tienes pendiente el reintento y la pregunta nueva de este ciclo (el intento anterior se conserva).",
      };
    case "transferencia":
      return {
        kind: "transferencia",
        skill: state.step.skill,
        hasDraft: draft,
        pendingSummaryEs: draft
          ? "Tienes un borrador sin enviar en la pregunta nueva de este ciclo (los intentos anteriores se conservan)."
          : "Tienes pendiente la pregunta nueva para cerrar este ciclo (los intentos anteriores se conservan).",
      };
    default: {
      const _exhaustive: never = state.step;
      return _exhaustive;
    }
  }
}

export function hasUnfinishedCycle(state: GuestPracticeState): boolean {
  return getUnfinishedCycleInfo(state) !== null;
}

export function hasHintForSupport(
  question: PreparedQuestion,
  level: SupportLevelId,
): boolean {
  switch (level) {
    case "frase-completa":
      return question.fullSentenceEn.length > 0 || question.template !== undefined;
    case "palabras-clave":
      return question.keywordsEn.length > 0;
    case "sin-pistas":
      return true;
    default: {
      const _exhaustive: never = level;
      return _exhaustive;
    }
  }
}

/**
 * Intentos hechos con versiones distintas de los hechos no son comparables:
 * la interfaz lo señala en resultado y progreso.
 */
export function summarizeAttemptFactVersions(
  attempts: readonly PracticeAttempt[],
  currentFactsVersion: number,
): {
  readonly hasMultipleVersions: boolean;
  readonly hasOutdatedAttempts: boolean;
} {
  return {
    hasMultipleVersions:
      new Set(attempts.map((attempt) => attempt.factsVersion)).size > 1,
    hasOutdatedAttempts: attempts.some(
      (attempt) => attempt.factsVersion !== currentFactsVersion,
    ),
  };
}

/**
 * Motivo para detenerse antes de abandonar un ciclo a medias, o null si la
 * persona ya lo confirmó o no hay nada que perder.
 */
function blockedByUnfinishedCycle(
  state: GuestPracticeState,
  action: {
    readonly discardActiveDraft?: boolean;
    readonly abandonUnfinishedCycle?: boolean;
  },
): "active_draft_exists" | "unfinished_cycle_exists" | null {
  const info = getUnfinishedCycleInfo(state);
  if (info === null || action.abandonUnfinishedCycle === true) {
    return null;
  }
  if (info.hasDraft) {
    return action.discardActiveDraft === true ? null : "active_draft_exists";
  }
  return "unfinished_cycle_exists";
}

export function isCvProposedFact(fact: PracticeFact): boolean {
  if (fact.origin !== undefined) {
    return fact.origin === "cv";
  }
  return fact.id.startsWith("cv-");
}

export function isFactBlockedByStaleCv(
  state: GuestPracticeState,
  fact: PracticeFact,
): boolean {
  return isCvProposalStale(state) && isCvProposedFact(fact);
}

/**
 * Indica si cambiar entre el caso de ejemplo y datos propios (o iniciar sin CV)
 * haría perder trabajo o datos introducidos por la persona.
 */
export function hasUserWorkToLose(state: GuestPracticeState): boolean {
  if (
    hasActiveDraft(state) ||
    state.attempts.length > 0 ||
    Object.keys(state.nextReviews).length > 0
  ) {
    return true;
  }

  if (state.caseId === "custom") {
    return (
      state.cvPages.length > 0 ||
      state.facts.length > 0 ||
      state.vacancyText.trim().length > 0 ||
      state.guidedAnswers.some((answer) => answer.trim().length > 0)
    );
  }

  // En el caso de ejemplo, solo se considera trabajo si la persona ya modificó algo
  return (
    state.factsVersion > 1 ||
    state.ambiguousDecision !== "pendiente" ||
    state.vacancyEditedByUser
  );
}

/**
 * Indica si cargar otro PDF reemplazaría un CV previo, hechos, respuestas sin CV
 * o trabajo en curso. No bloquea si la persona solo escribió la vacante antes de subir su primer PDF.
 */
export function hasWorkToLoseOnReplaceCv(state: GuestPracticeState): boolean {
  if (
    hasActiveDraft(state) ||
    state.attempts.length > 0 ||
    Object.keys(state.nextReviews).length > 0
  ) {
    return true;
  }

  if (state.caseId === "custom") {
    return (
      state.cvPages.length > 0 ||
      state.facts.length > 0 ||
      state.guidedAnswers.some((answer) => answer.trim().length > 0)
    );
  }

  return (
    state.factsVersion > 1 ||
    state.ambiguousDecision !== "pendiente"
  );
}

/**
 * Indica si el texto del CV fue editado después de la última propuesta de hechos,
 * por lo que las propuestas pendientes/excedentes pertenecen a una versión anterior.
 */
export function isCvProposalStale(state: GuestPracticeState): boolean {
  return state.caseId === "custom" && state.cvTextChangedSinceProposal;
}

export interface FactsScreenPolicy {
  readonly proposalStale: boolean;
  readonly canConfirmPendingProposal: boolean;
  readonly canDecideProposalAttribution: boolean;
  readonly canPromoteOverflow: boolean;
  readonly primaryAction: "update_from_cv" | "continue" | "none";
}

/**
 * Regla compartida por la máquina y /hechos para decidir qué acciones están
 * habilitadas cuando el texto del CV cambió respecto a la última propuesta.
 */
export function getFactsScreenPolicy(
  state: GuestPracticeState,
): FactsScreenPolicy {
  const proposalStale = isCvProposalStale(state);
  const canContinue = canProceedFromFacts(state);
  return {
    proposalStale,
    canConfirmPendingProposal: !proposalStale,
    canDecideProposalAttribution: !proposalStale,
    canPromoteOverflow: !proposalStale,
    primaryAction: proposalStale
      ? "update_from_cv"
      : canContinue
        ? "continue"
        : "none",
  };
}

/**
 * Devuelve el valor visible en el campo de vacante de /objetivo.
 * Oculta únicamente el puesto por defecto de Daniela cuando no fue editado,
 * conservando cualquier vacante guardada (incluidos snapshots sin vacancyEditedByUser).
 */
export function getObjectiveVacancyInputValue(
  state: GuestPracticeState,
): string {
  if (
    state.caseId === "daniela-rios" &&
    !state.vacancyEditedByUser &&
    state.vacancyText.trim() === DANIELA_CASE.targetRole
  ) {
    return "";
  }
  return state.vacancyText;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries: string[] = [];
  for (const key of keys) {
    const val = record[key];
    if (val !== undefined) {
      entries.push(`${JSON.stringify(key)}:${canonicalStringify(val)}`);
    }
  }
  return `{${entries.join(",")}}`;
}

/**
 * Huella exacta del estado guardado para ligar una autorización de reemplazo
 * únicamente al snapshot que la persona vio al confirmar.
 */
export function getGuestStateReplaceToken(state: GuestPracticeState): string {
  return canonicalStringify(state);
}

/**
 * Decide si el reemplazo del CV puede aplicarse con la autorización dada.
 * Si hay trabajo que perder y el estado actual no coincide con el snapshot autorizado,
 * exige confirmar de nuevo.
 */
export function evaluateCvReplacementAuthorization(
  currentState: GuestPracticeState,
  authorizedToken: string | null,
): "allow" | "needs_confirmation" {
  if (!hasWorkToLoseOnReplaceCv(currentState)) {
    return "allow";
  }
  if (
    authorizedToken !== null &&
    authorizedToken === getGuestStateReplaceToken(currentState)
  ) {
    return "allow";
  }
  return "needs_confirmation";
}

function resolvePreservedVacancyForCustom(state: GuestPracticeState): {
  readonly vacancyText: string;
  readonly targetRole: string;
  readonly vacancyEditedByUser: boolean;
} {
  if (state.caseId === "custom") {
    return {
      vacancyText: state.vacancyText,
      targetRole: deriveTargetRoleLabel(state.vacancyText),
      vacancyEditedByUser:
        state.vacancyEditedByUser || state.vacancyText.trim().length > 0,
    };
  }

  // Con Daniela activa: conserva lo que escribió la persona, pero jamás hereda el puesto por defecto de Daniela
  const userWroteOwnVacancy =
    state.vacancyEditedByUser ||
    state.vacancyText.trim() !== DANIELA_CASE.targetRole;
  if (!userWroteOwnVacancy) {
    return { vacancyText: "", targetRole: "", vacancyEditedByUser: false };
  }
  return {
    vacancyText: state.vacancyText,
    targetRole: deriveTargetRoleLabel(state.vacancyText),
    vacancyEditedByUser: true,
  };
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
    case "/objetivo":
    case "/sin-cv":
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

function buildPendingPracticeFactsFromProposed(
  proposed: ReturnType<typeof proposeFactsFromCvPagesWithMeta>["facts"],
  origin: Extract<FactOrigin, "cv" | "guided">,
): readonly PracticeFact[] {
  return proposed.map((item) => ({
    id: item.id,
    text: item.text,
    defaultText: item.text,
    sourceRef: item.sourceRef,
    sourcePage: item.sourcePage,
    sourceExcerpt: item.sourceExcerpt,
    origin,
    status: "pendiente" as const,
    editable: true,
    ambiguous: item.ambiguous,
    attribution: item.ambiguous ? ("pendiente" as const) : undefined,
    version: 1,
  }));
}

function createUniqueManualFactId(
  existingFacts: readonly PracticeFact[],
  factsVersion: number,
): string {
  const existingIds = new Set(existingFacts.map((fact) => fact.id));
  let counter = existingFacts.length + 1;
  while (existingIds.has(`manual-${factsVersion}-${counter}`)) {
    counter += 1;
  }
  return `manual-${factsVersion}-${counter}`;
}

function joinCvPagesExcerpt(pages: readonly CvPageText[]): string {
  return pages
    .filter((page) => page.text.trim().length > 0)
    .map((page) => page.text.trim())
    .join("\n\n")
    .slice(0, MAX_CV_TEXT_LENGTH);
}

function safePrepareQuestion(
  tutor: TextTutor,
  input: Parameters<TextTutor["prepareQuestion"]>[0],
): PreparedQuestion | null {
  try {
    const question = tutor.prepareQuestion(input);
    if (
      question === null ||
      typeof question !== "object" ||
      typeof question.id !== "string" ||
      question.id.length === 0 ||
      typeof question.promptEn !== "string" ||
      question.promptEn.length === 0
    ) {
      return null;
    }
    return question;
  } catch {
    return null;
  }
}

function safeReviewAttempt(
  tutor: TextTutor,
  input: Parameters<TextTutor["reviewAttempt"]>[0],
): PracticeAttempt["review"] | null {
  try {
    const review = tutor.reviewAttempt(input);
    if (
      review === null ||
      typeof review !== "object" ||
      typeof review.originalText !== "string" ||
      !Array.isArray(review.communicatedIdeas) ||
      !Array.isArray(review.corrections)
    ) {
      return null;
    }
    return review;
  } catch {
    return null;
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

    case "SWITCH_TO_SAMPLE_CASE": {
      if (state.caseId === "daniela-rios" && !hasUserWorkToLose(state)) {
        if (action.preferredSkill !== undefined && !canProceedFromFacts(state)) {
          return valid({
            ...state,
            step: { kind: "hechos", preferredSkill: action.preferredSkill },
          });
        }
        return valid(state);
      }

      if (hasUserWorkToLose(state) && action.confirmReplaceWork !== true) {
        return invalid(state, "active_work_exists");
      }

      const freshSample = createInitialGuestState();
      return valid({
        ...freshSample,
        agentFaults: state.agentFaults ?? [],
        scopes: freshScopes(state, ["vacancy", "guided", "cv"]),
        step:
          action.preferredSkill !== undefined
            ? { kind: "hechos", preferredSkill: action.preferredSkill }
            : { kind: "hechos" },
      });
    }

    case "UPDATE_VACANCY": {
      if (writesOverReplaced(state, "vacancy", action.over)) {
        return invalid(state, "content_replaced");
      }
      const normalized = normalizeVacancyText(action.vacancyText);
      const targetRole = deriveTargetRoleLabel(normalized);
      if (
        normalized === state.vacancyText &&
        targetRole === state.targetRole &&
        state.vacancyEditedByUser
      ) {
        return valid(state);
      }
      return valid({
        ...state,
        vacancyText: normalized,
        targetRole,
        vacancyEditedByUser: true,
      });
    }

    case "LOAD_CV_PREPARATION": {
      const imported = action.pages.slice(0, MAX_CV_PAGES);
      const numbers = imported.map((page) => page.pageNumber);
      const numbered =
        numbers.every(isImportablePage) &&
        new Set(numbers).size === numbers.length;
      const cleanedPages: CvPageText[] = imported.map((page, index) => ({
        pageNumber: numbered ? page.pageNumber : index + 1,
        text: page.text.slice(0, MAX_CV_TEXT_LENGTH),
      }));

      const fullExcerpt = joinCvPagesExcerpt(cleanedPages);
      if (fullExcerpt.trim().length === 0) {
        return invalid(state, "no_cv_text");
      }

      const authToken =
        action.expectedStateToken !== undefined
          ? action.expectedStateToken
          : action.confirmReplaceWork === true
            ? getGuestStateReplaceToken(state)
            : null;
      if (
        evaluateCvReplacementAuthorization(state, authToken) ===
        "needs_confirmation"
      ) {
        return invalid(state, "active_work_exists");
      }

      const safeFileName = sanitizeDisplayFileName(action.fileName);
      const preserved = resolvePreservedVacancyForCustom(state);
      const proposal = proposeFactsFromCvPagesWithMeta(
        cleanedPages,
        safeFileName,
      );
      const nextFacts = buildPendingPracticeFactsFromProposed(
        proposal.facts,
        "cv",
      );
      const nextOverflow = buildPendingPracticeFactsFromProposed(
        proposal.overflowFacts,
        "cv",
      );

      return valid({
        ...createEmptyGuestState(),
        agentFaults: state.agentFaults ?? [],
        scopes: freshScopes(
          state,
          preserved.vacancyText === state.vacancyText
            ? ["guided", "cv"]
            : ["vacancy", "guided", "cv"],
        ),
        caseId: "custom",
        sourceKind: "uploaded-pdf",
        targetRole: preserved.targetRole,
        vacancyText: preserved.vacancyText,
        vacancyEditedByUser: preserved.vacancyEditedByUser,
        cvFileName: safeFileName,
        cvExcerpt: fullExcerpt,
        cvPages: cleanedPages,
        cvTextChangedSinceProposal: false,
        omittedContacts: proposal.omittedContacts,
        omittedShortFragments: proposal.omittedShortFragments,
        overflowFacts: nextOverflow,
        facts: nextFacts,
        factsVersion: 1,
        step: { kind: "hechos" },
      });
    }

    case "UPDATE_CV_PAGE_TEXT": {
      if (writesOverReplaced(state, "cv", action.over)) {
        return invalid(state, "content_replaced");
      }
      if (state.caseId !== "custom" || state.cvPages.length === 0) {
        return invalid(state, "no_cv_text");
      }
      const nextText = action.text.slice(0, MAX_CV_TEXT_LENGTH);
      const targetPage = state.cvPages.find(
        (page) => page.pageNumber === action.pageNumber,
      );
      if (targetPage === undefined || targetPage.text === nextText) {
        return valid(state);
      }
      const nextPages = state.cvPages.map((page) =>
        page.pageNumber === action.pageNumber
          ? { ...page, text: nextText }
          : page,
      );
      return valid({
        ...state,
        cvPages: nextPages,
        cvExcerpt: joinCvPagesExcerpt(nextPages),
        cvTextChangedSinceProposal: true,
      });
    }

    case "PROPOSE_FACTS_FROM_CV": {
      if (state.caseId !== "custom" || state.cvPages.length === 0) {
        return invalid(state, "no_cv_text");
      }
      const fullExcerpt = joinCvPagesExcerpt(state.cvPages);
      if (fullExcerpt.trim().length === 0) {
        return invalid(state, "no_cv_text");
      }

      const ownFacts = state.facts.filter((fact) => !isCvProposedFact(fact));
      const hasConfirmedOrPractice =
        getConfirmedFacts(state.facts).some(isCvProposedFact) ||
        hasActiveDraft(state) ||
        state.attempts.length > 0 ||
        state.factsVersion > 1;

      if (hasConfirmedOrPractice && action.confirmReplaceWork !== true) {
        return invalid(state, "active_work_exists");
      }

      const proposal = proposeFactsFromCvPagesWithMeta(
        state.cvPages,
        state.cvFileName,
      );
      const ownTexts = new Set(ownFacts.map((fact) => fact.text.trim()));
      const isNewText = (fact: PracticeFact) => !ownTexts.has(fact.text.trim());
      const nextFacts = [
        ...buildPendingPracticeFactsFromProposed(proposal.facts, "cv").filter(
          isNewText,
        ),
        ...ownFacts,
      ];
      const nextOverflow = buildPendingPracticeFactsFromProposed(
        proposal.overflowFacts,
        "cv",
      ).filter(isNewText);
      const hadActivePractice =
        isActiveAttemptStep(state.step) || state.step.kind === "revision";

      return valid({
        ...state,
        cvExcerpt: fullExcerpt,
        cvTextChangedSinceProposal: false,
        omittedContacts: proposal.omittedContacts,
        omittedShortFragments: proposal.omittedShortFragments,
        overflowFacts: nextOverflow,
        facts: nextFacts,
        factsVersion: state.factsVersion + 1,
        phrasesInvalidatedNotice:
          hadActivePractice || state.phrasesInvalidatedNotice,
        step: { kind: "hechos" },
      });
    }

    case "UPDATE_GUIDED_ANSWER": {
      if (writesOverReplaced(state, "guided", action.over)) {
        return invalid(state, "content_replaced");
      }
      const nextAnswers: [string, string, string] = [
        state.guidedAnswers[0],
        state.guidedAnswers[1],
        state.guidedAnswers[2],
      ];
      nextAnswers[action.index] = action.text.slice(0, MAX_GUIDED_ANSWER_LENGTH);
      return valid({
        ...state,
        guidedAnswers: nextAnswers,
      });
    }

    case "SUBMIT_GUIDED_ANSWERS": {
      const proposal = proposeFactsFromGuidedAnswersWithMeta(
        state.guidedAnswers,
      );
      if (proposal.facts.length === 0) {
        return invalid(state, "empty_guided_answers");
      }

      const hasReplacingWork =
        hasActiveDraft(state) ||
        state.attempts.length > 0 ||
        Object.keys(state.nextReviews).length > 0 ||
        (state.caseId === "custom" &&
          (state.cvPages.length > 0 || state.facts.length > 0)) ||
        (state.caseId === "daniela-rios" &&
          (state.factsVersion > 1 || state.ambiguousDecision !== "pendiente"));

      if (hasReplacingWork && action.confirmReplaceWork !== true) {
        return invalid(state, "active_work_exists");
      }

      const preserved = resolvePreservedVacancyForCustom(state);
      const nextFacts = buildPendingPracticeFactsFromProposed(
        proposal.facts,
        "guided",
      );
      const nextOverflow = buildPendingPracticeFactsFromProposed(
        proposal.overflowFacts,
        "guided",
      );
      const excerpt = state.guidedAnswers
        .map((ans) => ans.trim())
        .filter((ans) => ans.length > 0)
        .join("\n\n");

      return valid({
        ...createEmptyGuestState(),
        agentFaults: state.agentFaults ?? [],
        scopes: freshScopes(
          state,
          preserved.vacancyText === state.vacancyText
            ? ["cv"]
            : ["vacancy", "cv"],
        ),
        caseId: "custom",
        sourceKind: "sin-cv",
        targetRole: preserved.targetRole,
        vacancyText: preserved.vacancyText,
        vacancyEditedByUser: preserved.vacancyEditedByUser,
        cvFileName: "",
        cvExcerpt: excerpt,
        cvPages: [],
        cvTextChangedSinceProposal: false,
        omittedContacts: proposal.omittedContacts,
        omittedShortFragments: proposal.omittedShortFragments,
        overflowFacts: nextOverflow,
        guidedAnswers: state.guidedAnswers,
        facts: nextFacts,
        factsVersion: 1,
        step: { kind: "hechos" },
      });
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

      const blocked = invalidated
        ? blockedByUnfinishedCycle(state, action)
        : null;
      if (blocked !== null) {
        return invalid(state, blocked);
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
          attribution: action.decision,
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

    case "DECIDE_FACT_ATTRIBUTION": {
      if (
        state.caseId === "daniela-rios" &&
        action.factId === FACT_IDS.responseTime
      ) {
        return transitionGuestState(
          state,
          {
            type: "DECIDE_AMBIGUOUS_FACT",
            decision: action.decision,
            discardActiveDraft: action.discardActiveDraft,
            abandonUnfinishedCycle: action.abandonUnfinishedCycle,
          },
          deps,
        );
      }

      const target = state.facts.find((fact) => fact.id === action.factId);
      if (target === undefined) {
        return invalid(state, "fact_not_found");
      }
      if (isFactBlockedByStaleCv(state, target)) {
        return invalid(state, "cv_text_changed");
      }

      const nextStatus =
        action.decision === "descartar"
          ? ("descartado" as const)
          : ("confirmado" as const);

      if (target.attribution === action.decision && target.status === nextStatus) {
        return valid(state);
      }

      const invalidated = shouldInvalidateStepForFactChange(
        state.step,
        action.factId,
        false,
      );

      const blocked = invalidated
        ? blockedByUnfinishedCycle(state, action)
        : null;
      if (blocked !== null) {
        return invalid(state, blocked);
      }

      const nextFacts = state.facts.map((fact) =>
        fact.id === action.factId
          ? {
              ...fact,
              status: nextStatus,
              attribution: action.decision,
              version: fact.version + 1,
            }
          : fact,
      );

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: state.factsVersion + 1,
        phrasesInvalidatedNotice:
          invalidated || state.phrasesInvalidatedNotice,
        step: invalidated ? { kind: "hechos" } : state.step,
      });
    }

    case "CONFIRM_FACT": {
      const target = state.facts.find((fact) => fact.id === action.factId);
      if (target === undefined) {
        return invalid(state, "fact_not_found");
      }
      if (isFactBlockedByStaleCv(state, target)) {
        return invalid(state, "cv_text_changed");
      }
      if (
        target.ambiguous &&
        (target.attribution === undefined ||
          target.attribution === "pendiente" ||
          target.attribution === "descartar")
      ) {
        return invalid(state, "fact_requires_attribution");
      }
      if (target.status === "confirmado") {
        return valid(state);
      }

      const nextFacts = state.facts.map((fact) =>
        fact.id === action.factId
          ? {
              ...fact,
              status: "confirmado" as const,
              version: fact.version + 1,
            }
          : fact,
      );

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: state.factsVersion + 1,
      });
    }

    case "DISCARD_FACT": {
      const target = state.facts.find((fact) => fact.id === action.factId);
      if (target === undefined) {
        return invalid(state, "fact_not_found");
      }

      if (
        state.caseId === "daniela-rios" &&
        action.factId === FACT_IDS.responseTime
      ) {
        return transitionGuestState(
          state,
          {
            type: "DECIDE_AMBIGUOUS_FACT",
            decision: "descartar",
            discardActiveDraft: action.discardActiveDraft,
            abandonUnfinishedCycle: action.abandonUnfinishedCycle,
          },
          deps,
        );
      }

      if (target.status === "descartado") {
        return valid(state);
      }

      const invalidated = shouldInvalidateStepForFactChange(
        state.step,
        action.factId,
        false,
      );

      const blocked = invalidated
        ? blockedByUnfinishedCycle(state, action)
        : null;
      if (blocked !== null) {
        return invalid(state, blocked);
      }

      const nextFacts = state.facts.map((fact) =>
        fact.id === action.factId
          ? {
              ...fact,
              status: "descartado" as const,
              attribution: fact.ambiguous ? ("descartar" as const) : fact.attribution,
              version: fact.version + 1,
            }
          : fact,
      );

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: state.factsVersion + 1,
        phrasesInvalidatedNotice:
          invalidated || state.phrasesInvalidatedNotice,
        step: invalidated ? { kind: "hechos" } : state.step,
      });
    }

    case "RESTORE_FACT": {
      const target = state.facts.find((fact) => fact.id === action.factId);
      if (target === undefined) {
        return invalid(state, "fact_not_found");
      }
      if (target.status !== "descartado") {
        return valid(state);
      }

      const nextFacts = state.facts.map((fact) =>
        fact.id === action.factId
          ? {
              ...fact,
              status: "pendiente" as const,
              attribution: fact.ambiguous ? ("pendiente" as const) : fact.attribution,
              version: fact.version + 1,
            }
          : fact,
      );

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: state.factsVersion + 1,
      });
    }

    case "ADD_CUSTOM_FACT": {
      const trimmed = action.text.trim().slice(0, MAX_FACT_LENGTH);
      if (trimmed.length === 0) {
        return invalid(state, "empty_fact");
      }
      const origin: FactOrigin =
        action.origin ??
        (action.sourceRef === undefined
          ? "manual"
          : state.sourceKind === "sin-cv"
            ? "guided"
            : "cv");
      if (origin === "cv" && isCvProposalStale(state)) {
        return invalid(state, "cv_text_changed");
      }
      const isAmbiguous = detectCollaborationCue(trimmed) !== undefined;
      const newFactId = createUniqueManualFactId(
        state.facts,
        state.factsVersion,
      );
      const shouldConfirm = action.confirmImmediately === true && !isAmbiguous;
      const newFact: PracticeFact = {
        id: newFactId,
        text: trimmed,
        defaultText: trimmed,
        sourceRef: action.sourceRef ?? "Añadido manualmente",
        sourcePage: isImportablePage(action.sourcePage)
          ? action.sourcePage
          : undefined,
        sourceExcerpt: trimmed,
        origin,
        status: shouldConfirm ? "confirmado" : "pendiente",
        editable: true,
        ambiguous: isAmbiguous,
        attribution: isAmbiguous ? "pendiente" : undefined,
        version: 1,
      };

      return valid({
        ...state,
        facts: [...state.facts, newFact],
        factsVersion: state.factsVersion + 1,
      });
    }

    case "PROMOTE_OVERFLOW_FACT": {
      if (isCvProposalStale(state)) {
        return invalid(state, "cv_text_changed");
      }
      const target = state.overflowFacts.find(
        (fact) => fact.id === action.factId,
      );
      if (target === undefined) {
        return invalid(state, "fact_not_found");
      }
      return valid({
        ...state,
        facts: [...state.facts, target],
        overflowFacts: state.overflowFacts.filter(
          (fact) => fact.id !== action.factId,
        ),
        factsVersion: state.factsVersion + 1,
      });
    }

    case "PROMOTE_ALL_OVERFLOW_FACTS": {
      if (isCvProposalStale(state)) {
        return invalid(state, "cv_text_changed");
      }
      if (state.overflowFacts.length === 0) {
        return valid(state);
      }
      return valid({
        ...state,
        facts: [...state.facts, ...state.overflowFacts],
        overflowFacts: [],
        factsVersion: state.factsVersion + 1,
      });
    }

    case "EDIT_FACT": {
      const target = state.facts.find((fact) => fact.id === action.factId);
      if (
        action.expectedVersion !== undefined &&
        (target?.version !== action.expectedVersion ||
          (action.expectedText !== undefined &&
            target.text !== action.expectedText))
      ) {
        return invalid(state, "fact_changed_elsewhere");
      }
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

      const nextFactsVersion = state.factsVersion + 1;
      const reevaluateCollaboration = state.caseId !== "daniela-rios";
      const nextFacts = state.facts.map((fact) => {
        if (fact.id !== action.factId) {
          return fact;
        }
        if (!reevaluateCollaboration) {
          return {
            ...fact,
            text: trimmed,
            version: fact.version + 1,
          };
        }
        // Un texto distinto no hereda la atribución: se vuelve a preguntar.
        if (fact.ambiguous || detectCollaborationCue(trimmed) !== undefined) {
          return {
            ...fact,
            text: trimmed,
            ambiguous: true,
            attribution: "pendiente" as const,
            status: "pendiente" as const,
            version: fact.version + 1,
          };
        }
        return {
          ...fact,
          text: trimmed,
          version: fact.version + 1,
        };
      });

      const nextStateForProceedCheck: GuestPracticeState = {
        ...state,
        facts: nextFacts,
      };
      const mustReturnToFacts =
        invalidated ||
        (state.step.kind !== "hechos" &&
          !canProceedFromFacts(nextStateForProceedCheck));
      const blocked = mustReturnToFacts
        ? blockedByUnfinishedCycle(state, action)
        : null;
      if (blocked !== null) {
        return invalid(state, blocked);
      }

      return valid({
        ...state,
        facts: nextFacts,
        factsVersion: nextFactsVersion,
        phrasesInvalidatedNotice:
          invalidated || state.phrasesInvalidatedNotice,
        step: mustReturnToFacts ? { kind: "hechos" } : state.step,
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

      const blocked = blockedByUnfinishedCycle(state, action);
      if (blocked !== null) {
        return invalid(state, blocked);
      }

      const nextTurnCounter = state.turnCounter + 1;
      const question = safePrepareQuestion(tutor, {
        caseId: state.caseId,
        skill: action.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: [],
        turnKind: "intento",
        factsVersion: state.factsVersion,
      });
      if (question === null) {
        return invalid(state, "tutor_failed");
      }

      const scheduledReview = state.nextReviews[action.skill];
      const recommendedForCurrentFacts =
        scheduledReview !== undefined &&
        scheduledReview.factsVersion === state.factsVersion
          ? scheduledReview.recommendedSupport
          : undefined;
      const initialSupport: SupportLevelId =
        recommendedForCurrentFacts !== undefined &&
        hasHintForSupport(question, recommendedForCurrentFacts)
          ? recommendedForCurrentFacts
          : hasHintForSupport(question, "frase-completa")
            ? "frase-completa"
            : "sin-pistas";

      return valid({
        ...state,
        phrasesInvalidatedNotice: false,
        turnCounter: nextTurnCounter,
        step: {
          kind: "intento",
          skill: action.skill,
          turnId: `turn-${nextTurnCounter}-${freshId()}`,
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
      if (action.turnId !== undefined && action.turnId !== state.step.turnId) {
        return invalid(state, "stale_question");
      }
      const hasGeneratedHint = hasHintForSupport(
        state.step.question,
        action.level,
      );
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
      if (action.turnId !== undefined && action.turnId !== state.step.turnId) {
        return invalid(state, "stale_question");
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
      if (action.turnId !== undefined && action.turnId !== state.step.turnId) {
        return invalid(state, "stale_question");
      }

      const trimmedDraft = (action.draft ?? state.step.draft)
        .slice(0, MAX_DRAFT_LENGTH)
        .trim();
      if (trimmedDraft.length === 0) {
        return invalid(state, "empty_attempt");
      }

      const confirmedFacts = getConfirmedFacts(state.facts);
      const review = safeReviewAttempt(tutor, {
        caseId: state.caseId,
        question: state.step.question,
        confirmedFacts,
        text: trimmedDraft,
        supportUsed: state.step.maxSupportSeen,
      });
      if (review === null) {
        return invalid(state, "tutor_failed");
      }

      const now = clock();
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
        createdAt: now.toISOString(),
        practiceDay: toLocalIsoDate(now),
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
      const question = safePrepareQuestion(tutor, {
        caseId: state.caseId,
        skill: state.step.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: state.step.seenQuestionIds,
        turnKind: "reintento",
        factsVersion: state.factsVersion,
      });
      if (question === null) {
        return invalid(state, "tutor_failed");
      }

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
          turnId: `turn-${nextTurnCounter}-${freshId()}`,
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
      const question = safePrepareQuestion(tutor, {
        caseId: state.caseId,
        skill: state.step.skill,
        targetRole: state.targetRole,
        confirmedFacts: getConfirmedFacts(state.facts),
        seenQuestionIds: state.step.seenQuestionIds,
        turnKind: "transferencia",
        factsVersion: state.factsVersion,
      });
      if (question === null) {
        return invalid(state, "tutor_failed");
      }

      return valid({
        ...state,
        turnCounter: nextTurnCounter,
        step: {
          kind: "transferencia",
          skill: state.step.skill,
          turnId: `turn-${nextTurnCounter}-${freshId()}`,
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
      const { review: nextReview, applied } = applyReviewAttempt({
        previousReview: state.nextReviews[state.step.skill],
        attempt: state.step.attempt,
        now,
        factsVersion: state.factsVersion,
        priorAttempts: state.attempts,
      });
      if (!applied) {
        return invalid(state, "duplicate_submission");
      }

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

    case "SAVE_AGENT_FAULTS": {
      if (action.faults.length === 0) {
        return invalid(state, "empty_agent_selection");
      }

      const existing = state.agentFaults ?? [];
      const seenIds = new Set(existing.map((item) => item.id));
      const confirmedFactIds = new Set(
        getConfirmedFacts(state.facts).map((fact) => fact.id),
      );
      const now = clock();
      const added = [];

      for (const fault of action.faults) {
        if (
          !isAgentFaultId(fault.id) ||
          !isFaultType(fault.type) ||
          !isSummaryOrigin(fault.origin) ||
          typeof fault.said !== "string" ||
          fault.said.trim().length === 0 ||
          fault.said.length > MAX_SENTENCE_LENGTH ||
          typeof fault.better !== "string" ||
          fault.better.trim().length === 0 ||
          fault.better.length > MAX_SENTENCE_LENGTH ||
          typeof fault.reason !== "string" ||
          fault.reason.trim().length === 0 ||
          fault.reason.length > MAX_REASON_LENGTH ||
          (fault.missed !== undefined &&
            (typeof fault.missed !== "string" ||
              fault.missed.trim().length === 0 ||
              fault.missed.length > MAX_SENTENCE_LENGTH))
        ) {
          return invalid(state, "invalid_agent_fault");
        }
        if (seenIds.has(fault.id)) {
          continue;
        }
        seenIds.add(fault.id);
        const linkedFactId =
          fault.factId !== undefined && confirmedFactIds.has(fault.factId)
            ? fault.factId
            : undefined;
        added.push(
          createSavedAgentFault(
            {
              id: fault.id,
              type: fault.type,
              said: fault.said,
              better: fault.better,
              reason: fault.reason,
              origin: fault.origin,
              ...(fault.missed !== undefined ? { missed: fault.missed } : {}),
              ...(linkedFactId !== undefined ? { factId: linkedFactId } : {}),
            },
            now,
          ),
        );
      }

      if (added.length === 0) {
        return valid(state);
      }

      if (existing.length + added.length > MAX_SAVED_AGENT_FAULTS) {
        return invalid(state, "agent_faults_limit");
      }

      return valid({
        ...state,
        agentFaults: [...existing, ...added],
      });
    }

    case "RECORD_AGENT_FAULT_REVIEW": {
      if (!isSupportLevelId(action.maxSupportSeen)) {
        return invalid(state, "invalid_agent_fault");
      }
      const existing = state.agentFaults ?? [];
      const index = existing.findIndex((item) => item.id === action.faultId);
      if (index === -1) {
        return invalid(state, "agent_fault_not_found");
      }

      const submissionId = action.submissionId.trim();
      const target = existing[index]!;
      if (
        submissionId.length === 0 ||
        target.appliedSubmissionIds.includes(submissionId)
      ) {
        return invalid(state, "duplicate_submission");
      }

      const answer = action.answer.slice(0, MAX_DRAFT_LENGTH).trim();
      if (answer.length === 0) {
        return invalid(state, "empty_attempt");
      }

      const { fault: updated, applied } = applyAgentFaultReview({
        fault: target,
        submissionId,
        answer,
        maxSupportSeen: action.maxSupportSeen,
        now: clock(),
      });
      if (!applied) {
        return invalid(state, "duplicate_submission");
      }

      const nextFaults = existing.map((item, itemIndex) =>
        itemIndex === index ? updated : item,
      );
      return valid({
        ...state,
        agentFaults: nextFaults,
      });
    }

    case "DELETE_AGENT_FAULT": {
      const existing = state.agentFaults ?? [];
      if (!existing.some((item) => item.id === action.faultId)) {
        return invalid(state, "agent_fault_not_found");
      }
      return valid({
        ...state,
        agentFaults: existing.filter((item) => item.id !== action.faultId),
      });
    }

    case "CLEAR_AGENT_FAULTS": {
      if ((state.agentFaults?.length ?? 0) === 0) {
        return valid(state);
      }
      return valid({
        ...state,
        agentFaults: [],
      });
    }

    case "CLEAR_ALL_DATA": {
      return valid({
        ...createEmptyGuestState(),
        scopes: freshScopes(state, ["vacancy", "guided", "cv"]),
      });
    }

    default: {
      const _exhaustive: never = action;
      return invalid(state, _exhaustive);
    }
  }
}
