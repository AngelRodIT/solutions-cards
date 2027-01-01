import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { MAX_DRAFT_LENGTH, MAX_FACT_LENGTH } from "../practice/sample-case.ts";
import type { Units } from "../usage/store.ts";

export const TUTOR_PROVIDER_NAME = "bedrock";
export const TUTOR_REVIEW_OPERATION = "tutor.review";

/**
 * Límites del tutor alineados en solo lectura con los límites de la app
 * (`MAX_FACT_LENGTH` = 300, `MAX_DRAFT_LENGTH` = 2000).
 * El tamaño máximo del cuerpo HTTP (`24 KiB`) contempla texto multibyte UTF-8
 * para hasta 8 hechos de 300 caracteres, respuesta de 2000 caracteres y metadatos JSON.
 */
export const TUTOR_LIMITS = Object.freeze({
  maxRequestBodyBytes: 24_576,
  minQuestionChars: 5,
  maxQuestionChars: 240,
  minConfirmedFacts: 1,
  maxConfirmedFacts: 8,
  maxFactIdChars: 48,
  minFactTextChars: 3,
  maxFactTextChars: MAX_FACT_LENGTH,
  minAnswerChars: 1,
  maxAnswerChars: MAX_DRAFT_LENGTH,
  maxOutputTokens: 600,
  temperature: 0.2,
  providerTimeoutMs: 15_000,
  maxRetriesOnInvalidOutput: 1,
  maxCorrections: 5,
  maxIdeaTextChars: 240,
  maxEvidenceChars: 300,
  maxCorrectionSnippetChars: 300,
  maxReasonChars: 280,
  maxReferenceSentenceChars: 500,
  maxTipChars: 280,
  /** Margen conservador para framing del protocolo Converse y tokens especiales. */
  inputTokenFramingBuffer: 250,
} as const);

export const FACT_ID_PATTERN = /^[A-Za-z0-9_-]{1,48}$/;
/** Deja margen para sufijos `-1` y `-2` dentro del límite de 128 caracteres de `usage`. */
export const TUTOR_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,120}$/;

/**
 * Calcula una cota superior conservadora en unidades del catálogo (`input_token`, `output_token`)
 * a partir de la petición exacta que se enviará a Bedrock Converse, incluyendo `system`,
 * `messages` y el esquema estructurado de `toolConfig`.
 */
export function calculateConservativeMaxUnits(commandInput: ConverseCommandInput): Units {
  const systemText = (commandInput.system ?? [])
    .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
    .join("\n");
  const messageText = (commandInput.messages ?? [])
    .flatMap((message) => message.content ?? [])
    .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
    .join("\n");
  const toolConfigText = commandInput.toolConfig ? JSON.stringify(commandInput.toolConfig) : "";

  const totalInputBytes =
    Buffer.byteLength(systemText, "utf8") +
    Buffer.byteLength(messageText, "utf8") +
    Buffer.byteLength(toolConfigText, "utf8");
  const maxOutputTokens = commandInput.inferenceConfig?.maxTokens ?? TUTOR_LIMITS.maxOutputTokens;

  return Object.freeze({
    input_token: Math.max(1, totalInputBytes + TUTOR_LIMITS.inputTokenFramingBuffer),
    output_token: Math.max(1, Math.min(maxOutputTokens, TUTOR_LIMITS.maxOutputTokens)),
  });
}

export interface UnverifiedPriceEstimateInput {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly inputMicroUsdPerMillion: number;
  readonly outputMicroUsdPerMillion: number;
}

/** Calcula costo en microdólares (redondeo conservador hacia arriba) solo para estimaciones explícitas. */
export function estimateMicroUsd(input: UnverifiedPriceEstimateInput): number {
  const inputCost = Math.ceil((input.inputTokens * input.inputMicroUsdPerMillion) / 1_000_000);
  const outputCost = Math.ceil((input.outputTokens * input.outputMicroUsdPerMillion) / 1_000_000);
  return inputCost + outputCost;
}
