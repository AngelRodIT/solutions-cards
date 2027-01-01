export type CapabilityState = "available" | "pending" | "standby";

export type AmplifyBackendConfigStatus =
  | { readonly kind: "unconfigured" }
  | { readonly kind: "local_loopback"; readonly hasPublishableKey: boolean }
  | { readonly kind: "remote_https"; readonly hasPublishableKey: boolean }
  | {
      readonly kind: "invalid_configuration";
      readonly reason: "invalid_url" | "insecure_non_loopback_http";
    };

export interface TextTutorStatus {
  readonly kind: "not_configured";
  readonly configured: false;
  readonly plannedProvider: "bedrock";
  readonly plannedPhase: "P4";
}

export interface VoiceProviderStatus {
  readonly kind: "standby";
  readonly configured: false;
  readonly acousticMetricsAvailable: false;
  readonly plannedProvider: "azure-speech";
}

export interface RuntimeCapabilities {
  readonly webBase: "available";
  readonly guestTextFlow: "available";
  readonly pdfCvImport: "pending";
  readonly rlsPersistenceAndUsage: "pending";
  readonly bedrockTextTutor: "pending";
  readonly voicePronunciation: "standby";
}

export interface RuntimeStatus {
  readonly status: "ok";
  readonly phase: "p1-guest-text";
  readonly cloudKeysRequired: false;
  readonly capabilities: RuntimeCapabilities;
  readonly providers: {
    readonly amplifyBackend: AmplifyBackendConfigStatus;
    readonly textTutor: TextTutorStatus;
    readonly voice: VoiceProviderStatus;
  };
}

export interface RuntimeStatusInput {
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function readTrimmedEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const raw = env[name];
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function inspectAmplifyBackendEnv(
  env: Readonly<Record<string, string | undefined>>,
): AmplifyBackendConfigStatus {
  const backendUrl = readTrimmedEnv(env, "AMPLIFY_BACKEND_URL");
  if (backendUrl === undefined) {
    return { kind: "unconfigured" };
  }

  let parsed: URL;
  try {
    parsed = new URL(backendUrl);
  } catch {
    return { kind: "invalid_configuration", reason: "invalid_url" };
  }

  const hasPublishableKey =
    readTrimmedEnv(env, "AMPLIFY_BACKEND_PUBLISHABLE_KEY") !== undefined;

  if (parsed.protocol === "https:") {
    return { kind: "remote_https", hasPublishableKey };
  }

  if (parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname)) {
    return { kind: "local_loopback", hasPublishableKey };
  }

  return {
    kind: "invalid_configuration",
    reason: "insecure_non_loopback_http",
  };
}

export function getRuntimeStatus(
  input: RuntimeStatusInput = {},
): RuntimeStatus {
  const env = input.env ?? process.env;

  return {
    status: "ok",
    phase: "p1-guest-text",
    cloudKeysRequired: false,
    capabilities: {
      webBase: "available",
      guestTextFlow: "available",
      pdfCvImport: "pending",
      rlsPersistenceAndUsage: "pending",
      bedrockTextTutor: "pending",
      voicePronunciation: "standby",
    },
    providers: {
      amplifyBackend: inspectAmplifyBackendEnv(env),
      textTutor: {
        kind: "not_configured",
        configured: false,
        plannedProvider: "bedrock",
        plannedPhase: "P4",
      },
      voice: {
        kind: "standby",
        configured: false,
        acousticMetricsAvailable: false,
        plannedProvider: "azure-speech",
      },
    },
  };
}

export function createStatusResponse(input: RuntimeStatusInput = {}): Response {
  const payload = getRuntimeStatus(input);
  return Response.json(payload, {
    status: 200,
    headers: {
      "cache-control": "no-store",
    },
  });
}

export function describeAmplifyBackendStatus(
  status: AmplifyBackendConfigStatus,
): string {
  switch (status.kind) {
    case "unconfigured":
      return "No configurado en este proceso (la app arranca sin claves cloud; inicia con aws amplifygen3 local run para conectarlo).";
    case "local_loopback":
      return status.hasPublishableKey
        ? "Detectado entorno local de Amplify Gen 3 en loopback con clave publicable presente."
        : "Detectado endpoint local en loopback sin clave publicable configurada.";
    case "remote_https":
      return status.hasPublishableKey
        ? "Endpoint HTTPS configurado con clave publicable presente."
        : "Endpoint HTTPS configurado sin clave publicable.";
    case "invalid_configuration":
      switch (status.reason) {
        case "invalid_url":
          return "Configuración de AMPLIFY_BACKEND_URL no válida (la app sigue disponible sin bloquear el arranque).";
        case "insecure_non_loopback_http":
          return "Se rechazó un endpoint HTTP fuera de loopback (usa HTTPS o el stack local de Amplify Gen 3).";
        default: {
          const _exhaustiveReason: never = status.reason;
          return _exhaustiveReason;
        }
      }
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function describeCapabilityState(state: CapabilityState): string {
  switch (state) {
    case "available":
      return "Disponible";
    case "pending":
      return "Pendiente";
    case "standby":
      return "En standby";
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}
