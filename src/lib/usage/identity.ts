export interface VerifiedIdentity {
  readonly kind: "guest" | "account";
  readonly id: string;
}

// Solo las identidades creadas aquí se aceptan: un objeto llegado del cliente no sirve.
const verified = new WeakSet<object>();

const IDENTITY_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function markVerified(kind: VerifiedIdentity["kind"], id: string): VerifiedIdentity {
  const identity = Object.freeze({ kind, id });
  verified.add(identity);
  return identity;
}

export function isVerifiedIdentity(value: unknown): value is VerifiedIdentity {
  return typeof value === "object" && value !== null && verified.has(value);
}

/** `userId` debe salir de una sesión ya verificada por el servidor, nunca de la petición. */
export function accountIdentity(userId: string): VerifiedIdentity | null {
  return IDENTITY_ID.test(userId) ? markVerified("account", userId) : null;
}
