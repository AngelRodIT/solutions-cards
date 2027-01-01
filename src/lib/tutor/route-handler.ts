import { GUEST_COOKIE_NAME, type GuestCookie } from "../usage/guest-session.ts";
import type { GuestSessionResult } from "../usage/service.ts";
import { parseTutorApiBody } from "./input.ts";
import { TUTOR_LIMITS } from "./limits.ts";
import { createTutorService } from "./service.ts";
import type { TutorConfig, TutorLogEntry, TutorModelProvider, TutorUsageGateway } from "./types.ts";

export interface TutorRouteDependencies {
  readonly usage: TutorUsageGateway & {
    ensureGuestSession(cookieValue: string | undefined): Promise<GuestSessionResult>;
  };
  readonly provider: TutorModelProvider;
  readonly getConfig: () => TutorConfig | null;
  readonly scheduleAfter: (task: () => Promise<unknown> | void) => void;
  readonly timeoutMs?: number;
  readonly log?: (entry: TutorLogEntry) => void;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function jsonResponse(body: unknown, status: number, cookies: readonly string[] = []): Response {
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function serializeGuestCookie(cookie: GuestCookie): string {
  const sameSite = cookie.sameSite === "lax" ? "Lax" : cookie.sameSite;
  const parts = [
    `${cookie.name}=${cookie.value}`,
    `Path=${cookie.path}`,
    `Max-Age=${cookie.maxAge}`,
    `SameSite=${sameSite}`,
  ];
  if (cookie.httpOnly) parts.push("HttpOnly");
  if (cookie.secure) parts.push("Secure");
  return parts.join("; ");
}

function readCookieValue(request: Request, name: string): string | undefined {
  const raw = request.headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      const value = trimmed.slice(name.length + 1);
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || !URL.canParse(`https://${host}`)) return false;
  const hostname = new URL(`https://${host}`).hostname;
  const expectedScheme = LOCAL_HOSTS.has(hostname) ? "http" : "https";
  const expectedOrigin = new URL(`${expectedScheme}://${host}`).origin;
  return origin === expectedOrigin;
}

async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415; error: string }> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("application/json")) {
    return { ok: false, status: 415, error: "tipo_de_contenido_no_admitido" };
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, status: 413, error: "peticion_demasiado_grande" };
    }
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const reader = request.body?.getReader();
  if (reader) {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      totalBytes += part.value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignorar error al cancelar el lector tras superar el tamaño máximo.
        }
        return { ok: false, status: 413, error: "peticion_demasiado_grande" };
      }
      chunks.push(part.value);
    }
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: "peticion_invalida" };
  }

  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, status: 400, error: "peticion_invalida" };
  }
}

const UNAVAILABLE_BODY = Object.freeze({
  ok: false,
  status: "no_disponible",
  message: "El tutor de texto no está disponible en este momento.",
});

export function createTutorPostHandler(deps: TutorRouteDependencies) {
  const tutorService = createTutorService({
    usage: deps.usage,
    provider: deps.provider,
    getConfig: deps.getConfig,
    timeoutMs: deps.timeoutMs,
    log: deps.log,
  });

  return async function handleTutorPost(request: Request): Promise<Response> {
    if (!isSameOrigin(request)) {
      return jsonResponse(
        {
          ok: false,
          status: "origen_no_permitido",
          message: "La solicitud debe originarse en el mismo sitio.",
        },
        403,
      );
    }

    const rawBody = await readBoundedJson(request, TUTOR_LIMITS.maxRequestBodyBytes);
    if (!rawBody.ok) {
      return jsonResponse(
        {
          ok: false,
          status: rawBody.error,
          message:
            rawBody.status === 413
              ? "La solicitud supera el tamaño máximo permitido."
              : "La solicitud no cumple el formato esperado.",
        },
        rawBody.status,
      );
    }

    const parsedBody = parseTutorApiBody(rawBody.value, request.headers.get("idempotency-key"));
    if (!parsedBody.ok) {
      return jsonResponse(
        {
          ok: false,
          status: "peticion_invalida",
          message: "Los datos enviados no cumplen el esquema requerido.",
        },
        400,
      );
    }

    if (deps.getConfig() === null) {
      return jsonResponse(UNAVAILABLE_BODY, 503);
    }

    const guestCookieValue = readCookieValue(request, GUEST_COOKIE_NAME);
    const session = await deps.usage.ensureGuestSession(guestCookieValue);
    if (!session.ok) {
      if (session.reason === "session_limit") {
        return jsonResponse(
          {
            ok: false,
            status: "limite_alcanzado",
            message: "Se alcanzó el límite temporal de sesiones para el tutor.",
          },
          429,
        );
      }
      return jsonResponse(UNAVAILABLE_BODY, 503);
    }

    if (session.cookie) {
      // Primera visita o cookie caducada/inválida: se emite la sesión sin llamar al modelo.
      // El cliente repite la petición con la misma clave idempotente ligada a esta identidad.
      return jsonResponse(
        {
          ok: false,
          status: "sesion_iniciada",
          message: "Se inició la sesión de invitado. Repite el envío con la misma clave idempotente.",
        },
        401,
        [serializeGuestCookie(session.cookie)],
      );
    }

    const result = await tutorService.reviewAttempt({
      identity: session.identity,
      idempotencyKey: parsedBody.value.idempotencyKey,
      input: parsedBody.value.input,
    });

    if (!result.ok && result.lateSettlement) {
      const late = result.lateSettlement;
      try {
        deps.scheduleAfter(() => late);
      } catch {
        // Si el entorno no ofrece ciclo posterior, `lateSettlement` ya absorbe rechazos.
      }
    }

    if (result.ok) {
      return jsonResponse(
        {
          ok: true,
          status: result.status,
          mode: result.providerMode,
          ...(result.status === "sin_contenido"
            ? {
                message:
                  "La revisión no dejó contenido verificable; puedes usar la plantilla de la aplicación.",
              }
            : {}),
          review: {
            communicatedIdeas: result.review.communicatedIdeas,
            corrections: result.review.corrections,
            correctedAnswer: result.review.correctedAnswer,
            hasVocabularySuggestions: result.review.hasVocabularySuggestions,
            nextTurnTipCode: result.review.nextTurnTipCode,
            nextTurnTip: result.review.nextTurnTip,
            tipOmitted: result.review.tipOmitted,
          },
        },
        200,
      );
    }

    switch (result.code) {
      case "quota_exceeded":
        return jsonResponse(
          {
            ok: false,
            status: "limite_alcanzado",
            message: "Se alcanzó el límite de uso del tutor. Puedes continuar con tu práctica guardada.",
          },
          429,
        );
      case "duplicate_request":
        return jsonResponse(
          {
            ok: false,
            status: "solicitud_duplicada",
            message: "Esta solicitud ya fue registrada con la misma clave idempotente.",
          },
          409,
        );
      case "invalid_model_output":
        return jsonResponse(
          {
            ok: false,
            status: "revision_no_valida",
            message: "No se pudo validar la revisión del tutor. Conserva tu intento y vuelve a intentarlo.",
          },
          502,
        );
      case "invalid_input":
        return jsonResponse(
          {
            ok: false,
            status: "peticion_invalida",
            message: "Los datos enviados no cumplen el esquema requerido.",
          },
          400,
        );
      case "not_configured":
      case "tariff_unverified":
      case "storage_unavailable":
      case "provider_rejected":
      case "provider_unknown":
      default:
        return jsonResponse(UNAVAILABLE_BODY, 503);
    }
  };
}
