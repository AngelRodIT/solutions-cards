// Única entrada pública del control de consumo. Toda llamada de pago pasa por `withReservation`.
import "server-only";
import { createUsageService, type ProviderCall, type ReservationRequest } from "./service.ts";
import { createBackendUsageStore, type UsageStore } from "./store.ts";

export { GUEST_COOKIE_NAME, type GuestCookie } from "./guest-session.ts";
export { accountIdentity, type VerifiedIdentity } from "./identity.ts";
export {
  ProviderNotExecutedError,
  type GuestSessionResult,
  type ProviderCall,
  type ReservationRequest,
  type ReservationResult,
  type ReservedCall,
} from "./service.ts";
export type { Units } from "./store.ts";

let instance: ReturnType<typeof createUsageService> | undefined;

// Sin URL o sin secreto las operaciones de pago se deniegan; la app sigue en pie.
function service() {
  if (instance) return instance;
  let store: UsageStore | undefined;
  try {
    const url = process.env.AMPLIFY_BACKEND_URL?.trim();
    store = url ? createBackendUsageStore(url) : undefined;
  } catch {
    store = undefined;
  }
  instance = createUsageService({ store, secret: process.env.USAGE_SESSION_SECRET });
  return instance;
}

export function withReservation<T>(request: ReservationRequest, call: ProviderCall<T>) {
  return service().withReservation(request, call);
}

export function readGuestIdentity(cookieValue: string | undefined) {
  return service().readGuestIdentity(cookieValue);
}

export function ensureGuestSession(cookieValue: string | undefined) {
  return service().ensureGuestSession(cookieValue);
}
