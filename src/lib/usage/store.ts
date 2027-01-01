import { defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import type { VerifiedIdentity } from "./identity.ts";

export type Units = Readonly<Record<string, number>>;

export type ReservationState = "reserved" | "reconciled" | "released" | "pending";

export type ReleaseEvidence = "not_sent" | "rejected_by_provider" | "provider_records";

export interface ReserveInput {
  identity: VerifiedIdentity;
  operation: string;
  idempotencyKey: string;
  provider: string;
  region: string;
  model: string;
  maxUnits: Units;
}

export type ReserveOutcome =
  | { outcome: "created" | "replayed"; id: string; state: ReservationState; reserved_microusd: number }
  | { outcome: "denied"; reason: string };

export type TransitionOutcome =
  | { outcome: "ok"; state: ReservationState; actual_microusd?: number }
  | { outcome: "rejected"; reason: string; state?: ReservationState };

export type Transition =
  | { to: "reconciled"; actualUnits: Units }
  | { to: "pending" }
  | { to: "released"; evidence: ReleaseEvidence };

export interface UsageStore {
  reserve(input: ReserveInput, now?: Date): Promise<ReserveOutcome>;
  transition(reservationId: string, transition: Transition): Promise<TransitionOutcome>;
  registerGuestSession(
    sid: string,
    expiresAt: Date,
    now?: Date,
  ): Promise<{ outcome: "created" } | { outcome: "denied"; reason: string }>;
}

const DATABASE_TIMEOUT_MS = 5_000;

/** Cliente `service_role`: firma con SigV4 y se usa únicamente en el servidor. */
export function createBackendUsageStore(backendUrl: string): UsageStore {
  const client = createClient(backendUrl, {
    awsCredentialsProvider: defaultChainCredentialsProvider("usage"),
  });

  async function call<T>(name: string, args: Record<string, unknown>, outcomes: string[]): Promise<T> {
    const { data, error } = await client
      .rpc(name, args)
      .abortSignal(AbortSignal.timeout(DATABASE_TIMEOUT_MS));
    const outcome = (data as { outcome?: unknown } | null)?.outcome;
    if (error || typeof outcome !== "string" || !outcomes.includes(outcome)) {
      throw new Error(`usage_storage_error:${name}`);
    }
    return data as T;
  }

  return {
    reserve: (input, now) =>
      call<ReserveOutcome>(
        "usage_reserve",
        {
          p_identity_kind: input.identity.kind,
          p_identity_id: input.identity.id,
          p_operation: input.operation,
          p_idempotency_key: input.idempotencyKey,
          p_provider: input.provider,
          p_region: input.region,
          p_model: input.model,
          p_max_units: input.maxUnits,
          p_now: now?.toISOString() ?? null,
        },
        ["created", "replayed", "denied"],
      ),
    transition: (reservationId, transition) =>
      call<TransitionOutcome>(
        "usage_transition",
        {
          p_id: reservationId,
          p_to: transition.to,
          p_actual_units: transition.to === "reconciled" ? transition.actualUnits : null,
          p_evidence: transition.to === "released" ? transition.evidence : null,
        },
        ["ok", "rejected"],
      ),
    registerGuestSession: (sid, expiresAt, now) =>
      call(
        "usage_register_guest_session",
        { p_sid: sid, p_expires_at: expiresAt.toISOString(), p_now: now?.toISOString() ?? null },
        ["created", "denied"],
      ),
  };
}
