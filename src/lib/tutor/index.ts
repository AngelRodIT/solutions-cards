// Módulo exclusivo de servidor para el tutor de texto en Amazon Bedrock.
import "server-only";
import { withReservation } from "../usage/index.ts";
import { createBedrockTutorProvider } from "./bedrock-provider.ts";
import { readTutorConfig } from "./config.ts";
import { createTutorService } from "./service.ts";
import type { TutorReviewCallOptions, TutorReviewResult } from "./types.ts";

export { readTutorConfig, UNVERIFIED_CANDIDATE_REFERENCE } from "./config.ts";
export { parseTutorApiBody, parseTutorReviewInput } from "./input.ts";
export { calculateConservativeMaxUnits, TUTOR_LIMITS } from "./limits.ts";
export { buildConverseReviewRequest, TUTOR_REVIEW_TOOL_CONFIG, TUTOR_REVIEW_TOOL_NAME } from "./prompt.ts";
export { prepareInputForModel, redactContactInfo, sanitizeTutorReviewInput } from "./sanitize.ts";
export { createTutorService } from "./service.ts";
export { buildCorrectedAnswer, validateModelReviewOutput } from "./validation.ts";
export { TUTOR_TIP_CODES, TUTOR_TIP_MESSAGES } from "./types.ts";
export type {
  FactAttribution,
  ModelValidationResult,
  TutorCommunicatedIdea,
  TutorConfig,
  TutorConfirmedFact,
  TutorCorrection,
  TutorCorrectionType,
  TutorLogEntry,
  TutorModelProvider,
  TutorReview,
  TutorReviewCallOptions,
  TutorReviewInput,
  TutorReviewResult,
  TutorTipCode,
  ValidationIssue,
} from "./types.ts";

let defaultService: ReturnType<typeof createTutorService> | undefined;

function getDefaultTutorService() {
  defaultService ??= createTutorService({
    usage: { withReservation },
    provider: createBedrockTutorProvider(),
    getConfig: () => readTutorConfig(),
  });
  return defaultService;
}

export function reviewAttemptWithTutor(options: TutorReviewCallOptions): Promise<TutorReviewResult> {
  return getDefaultTutorService().reviewAttempt(options);
}
