import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { markVerified, type VerifiedIdentity } from "./identity.ts";

export const GUEST_COOKIE_NAME = "__Host-sc_guest";
export const GUEST_SESSION_SECONDS = 7 * 24 * 60 * 60;

export interface GuestCookie {
  name: typeof GUEST_COOKIE_NAME;
  value: string;
  httpOnly: true;
  secure: true;
  sameSite: "lax";
  path: "/";
  maxAge: number;
}

const TOKEN = /^v1\.([A-Za-z0-9_-]{22})\.([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/;

export function isUsableSecret(secret: string | undefined): secret is string {
  return typeof secret === "string" && secret.trim().length >= 32;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function newGuestSession(secret: string, now: Date) {
  const sid = randomBytes(16).toString("base64url");
  const expires = Math.floor(now.getTime() / 1000) + GUEST_SESSION_SECONDS;
  const payload = `v1.${sid}.${expires}`;
  const cookie: GuestCookie = {
    name: GUEST_COOKIE_NAME,
    value: `${payload}.${sign(payload, secret)}`,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: GUEST_SESSION_SECONDS,
  };
  return { sid, expiresAt: new Date(expires * 1000), cookie };
}

export function readGuestSession(
  value: string | undefined,
  secret: string | undefined,
  now: Date,
): VerifiedIdentity | null {
  if (!isUsableSecret(secret) || typeof value !== "string") return null;
  const match = TOKEN.exec(value);
  if (!match) return null;
  const [, sid, expires, signature] = match as unknown as [string, string, string, string];
  const expected = sign(`v1.${sid}.${expires}`, secret);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  if (Number(expires) * 1000 <= now.getTime()) return null;
  return markVerified("guest", sid);
}
