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

/** Copia inmutable de lo reservado: el adaptador debe acotar la llamada con ella. */
export type ReservedCall = Readonly<Pick<ReserveInput, "provider" | "region" | "model" | "maxUnits">>;

export type ProviderCall<T> = (context: {
  signal: AbortSignal;
  request: ReservedCall;
  reservedMicroUsd: number;
}) => Promise<{ value: T; units: Units }>;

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
  | {
      status: "unknown";
      reservationId: string;
      settlement: "pending" | "reserved";
      cause: unknown;
      /** Solo tras el tiempo límite: termina cuando el proveedor responde, y nunca se rechaza. */
      lateSettlement?: Promise<"reconciled" | "pending" | "reserved">;
    };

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
  /** Reloj de la cookie, para pruebas; la base de datos usa siempre el suyo. */
  now?: () => Date;
  log?: (entry: UsageLogEntry) => void;
}

const OPERATION = /^[a-z][a-z0-9_.-]{0,63}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;
const PROVIDER = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const REGION = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$/;
const UNIT = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_RESERVED_UNITS = 999_999_999;
const MAX_ACTUAL_UNITS = 999_999_999_999;
const DEFAULT_PROVIDER_TIMEOUT_MS = 30_000;
const MAX_TIMER_MS = 2_147_483_647;

const matches = (pattern: RegExp, value: unknown) => typeof value === "string" && pattern.test(value);

const isIntegerBetween = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function copyUnits(units: unknown, min: number, max: number): Units | null {
  if (typeof units !== "object" || units === null) return null;
  const entries = Object.entries(units);
  const valid =
    entries.length > 0 && entries.every(([name, value]) => UNIT.test(name) && isIntegerBetween(value, min, max));
  return valid ? Object.freeze(Object.fromEntries(entries) as Record<string, number>) : null;
}

/** Lee cada campo una sola vez, antes de cualquier espera. */
function snapshotRequest(request: ReservationRequest) {
  const { identity, operation, idempotencyKey, provider, region, model } = request;
  const timeoutMs = request.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const maxUnits = copyUnits(request.maxUnits, 1, MAX_RESERVED_UNITS);
  const valid =
    maxUnits !== null &&
    matches(OPERATION, operation) &&
    matches(IDEMPOTENCY_KEY, idempotencyKey) &&
    matches(PROVIDER, provider) &&
    matches(REGION, region) &&
    matches(MODEL, model) &&
    isIntegerBetween(timeoutMs, 1, MAX_TIMER_MS);
  if (!valid) return null;
  return Object.freeze({ identity, operation, idempotencyKey, provider, region, model, maxUnits, timeoutMs });
}

export function createUsageService(options: UsageServiceOptions) {
  const { store, secret, now } = options;
  const sink = options.log ?? ((entry: UsageLogEntry) => console.info(JSON.stringify({ usage: entry })));
  const log = (entry: UsageLogEntry) => {
    try {
      sink(entry);
    } catch {
      // Un fallo al registrar no altera el consumo.
    }
  };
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
    input: ReservationRequest,
    call: ProviderCall<T>,
  ): Promise<ReservationResult<T>> {
    const request = snapshotRequest(input);
    const operation = request?.operation;
    const deny = (reason: string): ReservationResult<T> => {
      log({ event: "denied", operation, reason });
      return { status: "denied", reason };
    };

    if (!store || !isUsableSecret(secret)) return deny("not_configured");
    if (!request) return deny("invalid_request");
    if (!isVerifiedIdentity(request.identity)) return deny("invalid_identity");

    let reservation;
    try {
      reservation = await store.reserve(request);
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

    const reconcile = async (units: Units | null) => {
      const settled = units && (await settle(reservationId, { to: "reconciled", actualUnits: units }));
      if (!settled) return null;
      const costMicroUsd = settled.actual_microusd ?? null;
      log({ event: "reconciled", operation, reservationId, units, costMicroUsd: costMicroUsd ?? undefined });
      return { costMicroUsd };
    };

    const controller = new AbortController();
    const { provider, region, model, maxUnits } = request;
    const reservedMicroUsd = reservation.reserved_microusd;
    const answer = (async () => {
      const response = await call({
        signal: controller.signal,
        request: Object.freeze({ provider, region, model, maxUnits }),
        reservedMicroUsd,
      });
      return { value: response?.value, units: copyUnits(response?.units, 0, MAX_ACTUAL_UNITS) };
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
        controller.abort();
      }, request.timeoutMs);
    });

    let response;
    try {
      response = await Promise.race([answer, timeout]);
    } catch (cause) {
      if (cause instanceof ProviderNotExecutedError) {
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

    if (response === null) {
      const marked = markPending();
      // Con unidades reales se concilia; un error tardío no demuestra nada y deja la reserva como está.
      const lateSettlement = answer.then(
        async ({ units }) => {
          const before = await marked;
          if (await reconcile(units)) return "reconciled" as const;
          log({ event: "unsettled", operation, reservationId });
          return before;
        },
        () => marked,
      );
      const cause = new Error("provider_timeout");
      return { status: "unknown", reservationId, settlement: await marked, cause, lateSettlement };
    }

    const reconciled = await reconcile(response.units);
    return {
      status: "completed",
      reservationId,
      value: response.value,
      settlement: reconciled ? "reconciled" : await markPending(),
      costMicroUsd: reconciled?.costMicroUsd ?? null,
    };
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
      const registered = await store.registerGuestSession(session.sid, session.expiresAt);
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
