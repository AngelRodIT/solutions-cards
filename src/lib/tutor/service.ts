import { parseTutorReviewInput } from "./input.ts";
import {
  calculateConservativeMaxUnits,
  TUTOR_IDEMPOTENCY_KEY_PATTERN,
  TUTOR_LIMITS,
  TUTOR_PROVIDER_NAME,
  TUTOR_REVIEW_OPERATION,
} from "./limits.ts";
import { buildConverseReviewRequest } from "./prompt.ts";
import { sanitizeTutorReviewInput } from "./sanitize.ts";
import type {
  TutorConfig,
  TutorLogEntry,
  TutorModelProvider,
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

    // Sustituye correos, teléfonos, enlaces y direcciones antes de enviar al proveedor.
    // Toda cita de la respuesta del modelo se valida contra este texto enviado.
    const sentInput = sanitizeTutorReviewInput(parsedInput.value);
    const config = getConfig();
    if (config === null) {
      emitLog({
        event: "review_denied",
        skill: sentInput.skill,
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

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const attemptKey = `${callOptions.idempotencyKey}-${attempt}`;
      const commandInput = buildConverseReviewRequest({
        modelId: config.modelId,
        input: sentInput,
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
          skill: sentInput.skill,
          providerMode: provider.mode,
          attempts: attempt - 1,
          status: reservation.reason,
        });
        return {
          ok: false,
          code,
          reason: reservation.reason,
          providerMode: provider.mode,
          attempts: attempt - 1,
        };
      }

      if (reservation.status === "duplicate") {
        emitLog({
          event: "review_denied",
          skill: sentInput.skill,
          providerMode: provider.mode,
          attempts: attempt - 1,
          status: "duplicate",
        });
        return {
          ok: false,
          code: "duplicate_request",
          reason: "duplicate_idempotency_key",
          providerMode: provider.mode,
          attempts: attempt - 1,
          reservationId: reservation.reservationId,
          reservationState: reservation.state,
        };
      }

      if (reservation.status === "not_executed") {
        emitLog({
          event: "review_failed",
          skill: sentInput.skill,
          providerMode: provider.mode,
          attempts: attempt,
          status: "not_executed",
        });
        return {
          ok: false,
          code: "provider_rejected",
          reason: "provider_rejected",
          providerMode: provider.mode,
          attempts: attempt,
          reservationId: reservation.reservationId,
          settlement: reservation.settlement,
        };
      }

      if (reservation.status === "unknown") {
        // Nunca se reintenta ante tiempo límite o resultado desconocido.
        emitLog({
          event: "review_failed",
          skill: sentInput.skill,
          providerMode: provider.mode,
          attempts: attempt,
          status: "unknown",
        });
        return {
          ok: false,
          code: "provider_unknown",
          reason: "provider_unknown",
          providerMode: provider.mode,
          attempts: attempt,
          reservationId: reservation.reservationId,
          settlement: reservation.settlement,
          lateSettlement: reservation.lateSettlement,
        };
      }

      // status === "completed": validar la respuesta como dato no fiable contra el texto enviado.
      lastReservationId = reservation.reservationId;
      lastSettlement = reservation.settlement;
      const invoked = reservation.value;

      if (invoked.stopReason && !VALID_STOP_REASONS.has(invoked.stopReason)) {
        lastValidationIssues = Object.freeze([
          {
            code: "invalid_schema",
            path: "$.stopReason",
            detail: `La respuesta del modelo no terminó normalmente (${invoked.stopReason}).`,
          },
        ]);
      } else {
        const validated = validateModelReviewOutput(invoked.rawText, sentInput);
        if (validated.ok) {
          emitLog({
            event: "review_completed",
            skill: sentInput.skill,
            providerMode: provider.mode,
            attempts: attempt,
            status: reservation.settlement,
            latencyMs: invoked.latencyMs,
          });
          return {
            ok: true,
            providerMode: provider.mode,
            review: validated.review,
            discardedIssues: validated.discardedIssues,
            attempts: attempt,
            reservationId: reservation.reservationId,
            settlement: reservation.settlement,
            costMicroUsd: reservation.costMicroUsd,
            usage: invoked.units,
            latencyMs: invoked.latencyMs,
          };
        }
        lastValidationIssues = validated.issues;
      }

      if (attempt < maxAttempts) {
        emitLog({
          event: "review_retry",
          skill: sentInput.skill,
          providerMode: provider.mode,
          attempts: attempt,
          status: "invalid_model_output",
          latencyMs: invoked.latencyMs,
        });
      }
    }

    emitLog({
      event: "review_failed",
      skill: sentInput.skill,
      providerMode: provider.mode,
      attempts: maxAttempts,
      status: "invalid_model_output",
    });

    return {
      ok: false,
      code: "invalid_model_output",
      reason: "invalid_model_output",
      providerMode: provider.mode,
      attempts: maxAttempts,
      reservationId: lastReservationId,
      settlement: lastSettlement,
      validationIssues: lastValidationIssues,
    };
  }

  return { reviewAttempt };
}
