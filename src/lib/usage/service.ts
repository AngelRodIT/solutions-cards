import {
  isUsableSecret,
  newGuestSession,
  readGuestSession,
  type GuestCookie,
} from "./guest-session.ts";
import { isVerifiedIdentity, markVerified, type VerifiedIdentity } from "./identity.ts";
import type { ReservationState, ReserveInput, Transition, Units, UsageStore } from "./store.ts";

export class ProviderNotExecutedError extends Error {
  readonly evidence: "not_sent" | "rejected_by_provider";

  /** Lanzar solo si consta que el proveedor no ejecutó ni cobrará la operación. */
  constructor(evidence: "not_sent" | "rejected_by_provider", options?: ErrorOptions) {
    super(`provider_not_executed:${evidence}`, options);
    this.name = "ProviderNotExecutedError";
    this.evidence = evidence;
  }
}

export interface ReservationRequest extends ReserveInput {
  timeoutMs?: number;
}

export type ProviderCall<T> = (context: { signal: AbortSignal }) => Promise<{ value: T; units: Units }>;

export type ReservationResult<T> =
  | { status: "denied"; reason: string }
  /** La clave ya se usó: no se vuelve a llamar al proveedor. */
  | { status: "duplicate"; reservationId: string; state: ReservationState }
  | {
      status: "completed";
      reservationId: string;
      value: T;
      settlement: "reconciled" | "pending" | "reserved";
      costMicroUsd: number | null;
    }
  | { status: "not_executed"; reservationId: string; settlement: "released" | "reserved"; cause: unknown }
  | { status: "unknown"; reservationId: string; settlement: "pending" | "reserved"; cause: unknown };

export type GuestSessionResult =
  | { ok: true; identity: VerifiedIdentity; cookie?: GuestCookie }
  | { ok: false; reason: string };

/** Solo unidades, estados e identificadores de reserva: nunca contenido, identidad ni errores. */
export interface UsageLogEntry {
  event: "reserved" | "denied" | "duplicate" | "reconciled" | "released" | "pending" | "unsettled";
  operation?: string;
  reservationId?: string;
  reason?: string;
  units?: Units;
  costMicroUsd?: number;
}

export interface UsageServiceOptions {
  store: UsageStore | undefined;
  secret: string | undefined;
  /** Reloj para pruebas; la base de datos solo admite que adelante al suyo. */
  now?: () => Date;
  log?: (entry: UsageLogEntry) => void;
}

const OPERATION = /^[a-z][a-z0-9_.-]{0,63}$/;
const DEFAULT_PROVIDER_TIMEOUT_MS = 30_000;

export function createUsageService(options: UsageServiceOptions) {
  const { store, secret, now } = options;
  const log = options.log ?? ((entry: UsageLogEntry) => console.info(JSON.stringify({ usage: entry })));
  const currentTime = () => now?.() ?? new Date();

  async function settle(reservationId: string, transition: Transition) {
    try {
      const result = await store!.transition(reservationId, transition);
      return result.outcome === "ok" ? result : null;
    } catch {
      return null;
    }
  }

  async function withReservation<T>(
    request: ReservationRequest,
    call: ProviderCall<T>,
  ): Promise<ReservationResult<T>> {
    const operation = OPERATION.test(request.operation) ? request.operation : undefined;
    const deny = (reason: string): ReservationResult<T> => {
      log({ event: "denied", operation, reason });
      return { status: "denied", reason };
    };

    if (!store || !isUsableSecret(secret)) return deny("not_configured");
    if (!isVerifiedIdentity(request.identity)) return deny("invalid_identity");

    let reservation;
    try {
      reservation = await store.reserve({ ...request, maxUnits: { ...request.maxUnits } }, now?.());
    } catch {
      return deny("storage_unavailable");
    }
    if (reservation.outcome === "denied") return deny(reservation.reason);

    const reservationId = reservation.id;
    if (reservation.outcome === "replayed") {
      log({ event: "duplicate", operation, reservationId });
      return { status: "duplicate", reservationId, state: reservation.state };
    }
    log({ event: "reserved", operation, reservationId, units: request.maxUnits });

    const markPending = async (): Promise<"pending" | "reserved"> => {
      const settled = await settle(reservationId, { to: "pending" });
      log({ event: settled ? "pending" : "unsettled", operation, reservationId });
      return settled ? "pending" : "reserved";
    };

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let response: { value: T; units: Units };
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("provider_timeout"));
        }, request.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS);
      });
      response = await Promise.race([call({ signal: controller.signal }), timeout]);
    } catch (cause) {
      // Tras un timeout no se sabe qué hizo el proveedor, aunque el aborto diga otra cosa.
      if (cause instanceof ProviderNotExecutedError && !controller.signal.aborted) {
        const released = await settle(reservationId, { to: "released", evidence: cause.evidence });
        log({ event: released ? "released" : "unsettled", operation, reservationId });
        return {
          status: "not_executed",
          reservationId,
          settlement: released ? "released" : "reserved",
          cause,
        };
      }
      return { status: "unknown", reservationId, settlement: await markPending(), cause };
    } finally {
      clearTimeout(timer);
    }

    const reconciled = await settle(reservationId, { to: "reconciled", actualUnits: response?.units });
    if (!reconciled) {
      return {
        status: "completed",
        reservationId,
        value: response?.value,
        settlement: await markPending(),
        costMicroUsd: null,
      };
    }
    const costMicroUsd = reconciled.actual_microusd ?? null;
    log({
      event: "reconciled",
      operation,
      reservationId,
      units: response.units,
      costMicroUsd: costMicroUsd ?? undefined,
    });
    return { status: "completed", reservationId, value: response.value, settlement: "reconciled", costMicroUsd };
  }

  function readGuestIdentity(cookieValue: string | undefined): VerifiedIdentity | null {
    return readGuestSession(cookieValue, secret, currentTime());
  }

  /** Reutiliza la sesión válida de la cookie o crea una, dentro del límite de creación. */
  async function ensureGuestSession(cookieValue: string | undefined): Promise<GuestSessionResult> {
    if (!store || !isUsableSecret(secret)) return { ok: false, reason: "not_configured" };
    const existing = readGuestIdentity(cookieValue);
    if (existing) return { ok: true, identity: existing };

    const session = newGuestSession(secret, currentTime());
    try {
      const registered = await store.registerGuestSession(session.sid, session.expiresAt, now?.());
      if (registered.outcome === "denied") {
        log({ event: "denied", reason: registered.reason });
        return { ok: false, reason: registered.reason };
      }
    } catch {
      log({ event: "denied", reason: "storage_unavailable" });
      return { ok: false, reason: "storage_unavailable" };
    }
    return { ok: true, identity: markVerified("guest", session.sid), cookie: session.cookie };
  }

  return { withReservation, readGuestIdentity, ensureGuestSession };
}
