import { parseTutorReviewInput } from "./input.ts";
import {
  calculateConservativeMaxUnits,
  TUTOR_IDEMPOTENCY_KEY_PATTERN,
  TUTOR_LIMITS,
  TUTOR_PROVIDER_NAME,
  TUTOR_REVIEW_OPERATION,
} from "./limits.ts";
import { buildConverseReviewRequest } from "./prompt.ts";
import { prepareInputForModel } from "./sanitize.ts";
import type {
  TutorConfig,
  TutorLogEntry,
  TutorModelProvider,
  TutorReview,
  TutorReviewCallOptions,
  TutorReviewResult,
  TutorUsageGateway,
  ValidationIssue,
} from "./types.ts";
import { validateModelReviewOutput } from "./validation.ts";

export interface TutorServiceOptions {
  readonly usage: TutorUsageGateway;
  readonly provider: TutorModelProvider;
  readonly getConfig: () => TutorConfig | null;
  readonly timeoutMs?: number;
  readonly log?: (entry: TutorLogEntry) => void;
}

const QUOTA_DENIAL_REASONS = new Set([
  "global_limit",
  "identity_limit",
  "daily_limit",
  "period_closed",
  "session_limit",
  "eval_budget_limit",
]);

const VALID_STOP_REASONS = new Set(["end_turn", "tool_use"]);

function classifyDeniedReason(
  reason: string,
): "not_configured" | "tariff_unverified" | "quota_exceeded" | "storage_unavailable" | "duplicate_request" {
  if (reason === "not_configured") return "not_configured";
  if (reason === "tariff_unverified") return "tariff_unverified";
  if (reason === "storage_unavailable") return "storage_unavailable";
  if (reason === "idempotency_conflict") return "duplicate_request";
  if (QUOTA_DENIAL_REASONS.has(reason)) return "quota_exceeded";
  return "not_configured";
}

function translateReviewIds(
  review: TutorReview,
  modelIdToClientId: ReadonlyMap<string, string>,
): TutorReview {
  return Object.freeze({
    ...review,
    communicatedIdeas: Object.freeze(
      review.communicatedIdeas.map((item) =>
        Object.freeze({
          ...item,
          factId: modelIdToClientId.get(item.factId) ?? item.factId,
        }),
      ),
    ),
  });
}

export function createTutorService(options: TutorServiceOptions) {
  const { usage, provider, getConfig } = options;
  const timeoutMs = options.timeoutMs ?? TUTOR_LIMITS.providerTimeoutMs;
  const sink =
    options.log ??
    ((entry: TutorLogEntry) => {
      console.info(JSON.stringify({ tutor: entry }));
    });

  const emitLog = (entry: TutorLogEntry) => {
    try {
      sink(entry);
    } catch {
      // Un fallo en el registro nunca altera el resultado del tutor.
    }
  };

  async function reviewAttempt(callOptions: TutorReviewCallOptions): Promise<TutorReviewResult> {
    const parsedInput = parseTutorReviewInput(callOptions.input);
    if (!parsedInput.ok) {
      return {
        ok: false,
        code: "invalid_input",
        reason: parsedInput.reason,
        providerMode: provider.mode,
        attempts: 0,
      };
    }

    if (!TUTOR_IDEMPOTENCY_KEY_PATTERN.test(callOptions.idempotencyKey)) {
      return {
        ok: false,
        code: "invalid_input",
        reason: "invalid_idempotency_key",
        providerMode: provider.mode,
        attempts: 0,
      };
    }

    // Sanea pregunta, hechos y respuesta, y asigna alias internos `h1`, `h2`... sin IDs del cliente.
    const { aliasedInput, modelIdToClientId } = prepareInputForModel(parsedInput.value);
    const config = getConfig();
    if (config === null) {
      emitLog({
        event: "review_denied",
        skill: aliasedInput.skill,
        providerMode: provider.mode,
        attempts: 0,
        status: "not_configured",
      });
      return {
        ok: false,
        code: "not_configured",
        reason: "tutor_not_configured",
        providerMode: provider.mode,
        attempts: 0,
      };
    }

    const maxAttempts = 1 + TUTOR_LIMITS.maxRetriesOnInvalidOutput;
    let lastValidationIssues: readonly ValidationIssue[] = [];
    let lastReservationId: string | undefined;
    let lastSettlement: "reconciled" | "pending" | "reserved" | undefined;
    let executedAttempts = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalLatencyMs = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const attemptKey = `${callOptions.idempotencyKey}-${attempt}`;
      const commandInput = buildConverseReviewRequest({
        modelId: config.modelId,
        input: aliasedInput,
        maxOutputTokens: TUTOR_LIMITS.maxOutputTokens,
        isRetry: attempt > 1,
      });
      const maxUnits = calculateConservativeMaxUnits(commandInput);

      const reservation = await usage.withReservation(
        {
          identity: callOptions.identity,
          operation: TUTOR_REVIEW_OPERATION,
          idempotencyKey: attemptKey,
          provider: TUTOR_PROVIDER_NAME,
          region: config.region,
          model: config.modelId,
          maxUnits,
          timeoutMs,
        },
        async ({ signal, request: reserved }) => {
          const invoked = await provider.invoke({ commandInput, reserved, signal });
          return { value: invoked, units: invoked.units };
        },
      );

      if (reservation.status === "denied") {
        const code = classifyDeniedReason(reservation.reason);
        emitLog({
          event: "review_denied",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: reservation.reason,
        });
        return {
          ok: false,
          code,
          reason: reservation.reason,
          providerMode: provider.mode,
          attempts: executedAttempts,
          ...(executedAttempts > 0
            ? {
                usage: Object.freeze({ input_token: totalInputTokens, output_token: totalOutputTokens }),
                latencyMs: totalLatencyMs,
              }
            : {}),
        };
      }

      if (reservation.status === "duplicate") {
        emitLog({
          event: "review_denied",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: "duplicate",
        });
        return {
          ok: false,
          code: "duplicate_request",
          reason: "duplicate_idempotency_key",
          providerMode: provider.mode,
          attempts: executedAttempts,
          reservationId: reservation.reservationId,
          reservationState: reservation.state,
        };
      }

      executedAttempts = attempt;

      if (reservation.status === "not_executed") {
        emitLog({
          event: "review_failed",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: "not_executed",
          ...(totalLatencyMs > 0 ? { latencyMs: totalLatencyMs } : {}),
        });
        return {
          ok: false,
          code: "provider_rejected",
          reason: "provider_rejected",
          providerMode: provider.mode,
          attempts: executedAttempts,
          reservationId: reservation.reservationId,
          settlement: reservation.settlement,
          ...(totalInputTokens > 0 || totalOutputTokens > 0 || totalLatencyMs > 0
            ? {
                usage: Object.freeze({ input_token: totalInputTokens, output_token: totalOutputTokens }),
                latencyMs: totalLatencyMs,
              }
            : {}),
        };
      }

      if (reservation.status === "unknown") {
        // Nunca se reintenta ante tiempo límite o resultado desconocido.
        emitLog({
          event: "review_failed",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: "unknown",
          ...(totalLatencyMs > 0 ? { latencyMs: totalLatencyMs } : {}),
        });
        return {
          ok: false,
          code: "provider_unknown",
          reason: "provider_unknown",
          providerMode: provider.mode,
          attempts: executedAttempts,
          reservationId: reservation.reservationId,
          settlement: reservation.settlement,
          lateSettlement: reservation.lateSettlement,
          ...(totalInputTokens > 0 || totalOutputTokens > 0 || totalLatencyMs > 0
            ? {
                usage: Object.freeze({ input_token: totalInputTokens, output_token: totalOutputTokens }),
                latencyMs: totalLatencyMs,
              }
            : {}),
        };
      }

      // status === "completed": acumula consumo y latencia y valida contra el texto saneado.
      lastReservationId = reservation.reservationId;
      lastSettlement = reservation.settlement;
      const invoked = reservation.value;
      totalInputTokens += invoked.units.input_token ?? 0;
      totalOutputTokens += invoked.units.output_token ?? 0;
      totalLatencyMs += invoked.latencyMs;

      // Solo se reintenta ante JSON ilegible o esquema incorrecto con fin normal explícito (`end_turn`/`tool_use`).
      // Un `stopReason` ausente, vacío o anómalo (`content_filtered`, `guardrail_intervened`, `max_tokens`, etc.)
      // termina sin segunda llamada.
      const hasExplicitNormalStop =
        typeof invoked.stopReason === "string" && VALID_STOP_REASONS.has(invoked.stopReason);
      if (!hasExplicitNormalStop) {
        lastValidationIssues = Object.freeze([
          {
            code: "invalid_schema",
            path: "$.stopReason",
            detail: `La respuesta del modelo no terminó con un fin normal explícito (${invoked.stopReason || "ausente"}).`,
          },
        ]);
        break;
      }

      const validated = validateModelReviewOutput(invoked.rawText, aliasedInput);
      if (validated.ok) {
        const translatedReview = translateReviewIds(validated.review, modelIdToClientId);
        const reviewStatus = validated.hasUsefulContent ? "revisada" : "sin_contenido";
        emitLog({
          event: "review_completed",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: `${reviewStatus}:${reservation.settlement}`,
          latencyMs: totalLatencyMs,
        });
        return {
          ok: true,
          status: reviewStatus,
          providerMode: provider.mode,
          review: translatedReview,
          discardedIssues: validated.discardedIssues,
          attempts: executedAttempts,
          reservationId: reservation.reservationId,
          settlement: reservation.settlement,
          costMicroUsd: reservation.costMicroUsd,
          usage: Object.freeze({
            input_token: totalInputTokens,
            output_token: totalOutputTokens,
          }),
          latencyMs: totalLatencyMs,
        };
      }
      lastValidationIssues = validated.issues;

      // Solo se reintenta si la primera reserva quedó conciliada (nunca en `pending` o `reserved`).
      if (attempt < maxAttempts && reservation.settlement === "reconciled") {
        emitLog({
          event: "review_retry",
          skill: aliasedInput.skill,
          providerMode: provider.mode,
          attempts: executedAttempts,
          status: "invalid_model_output",
          latencyMs: invoked.latencyMs,
        });
      } else {
        break;
      }
    }

    emitLog({
      event: "review_failed",
      skill: aliasedInput.skill,
      providerMode: provider.mode,
      attempts: executedAttempts,
      status: "invalid_model_output",
      latencyMs: totalLatencyMs,
    });

    return {
      ok: false,
      code: "invalid_model_output",
      reason: "invalid_model_output",
      providerMode: provider.mode,
      attempts: executedAttempts,
      reservationId: lastReservationId,
      settlement: lastSettlement,
      validationIssues: lastValidationIssues,
      usage: Object.freeze({
        input_token: totalInputTokens,
        output_token: totalOutputTokens,
      }),
      latencyMs: totalLatencyMs,
    };
  }

  return { reviewAttempt };
}
