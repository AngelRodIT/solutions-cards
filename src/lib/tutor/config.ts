import type { TutorConfig } from "./types.ts";

const REGION_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$/;

/**
 * Referencia documental del modelo candidato, explícitamente SIN verificar en cuenta AWS.
 * No se usa como valor por defecto en ejecución ni desbloquea reservas de consumo.
 */
export const UNVERIFIED_CANDIDATE_REFERENCE = Object.freeze({
  verified: false as const,
  provider: "bedrock" as const,
  candidateModelName: "Amazon Nova 2 Lite",
  candidateModelIds: Object.freeze([
    "us.amazon.nova-2-lite-v1:0",
    "global.amazon.nova-2-lite-v1:0",
  ]),
  regionStatus: "pendiente de verificar en la cuenta AWS",
  /** Referencia pública consultada el 2027-01-01 (no verificada en factura ni migración). */
  referenceInputMicroUsdPerMillion: 300_000, // USD 0.30 / 1M tokens
  referenceOutputMicroUsdPerMillion: 2_500_000, // USD 2.50 / 1M tokens
  pricingSourceUrl: "https://aws.amazon.com/bedrock/pricing/",
  inferenceProfilesSourceUrl:
    "https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html",
  modelCardSourceUrl:
    "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html",
  consultedDate: "2027-01-01",
});

function readTrimmed(
  env: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  const raw = env[key];
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Lee región y modelo desde variables de servidor (compatibles con la integración `bedrock`
 * de Amplify Gen 3: `BEDROCK_REGION` y `BEDROCK_MODEL_ID` o `AI_MODEL_ID`).
 * Nunca inventa una región ni un modelo por defecto.
 */
export function readTutorConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): TutorConfig | null {
  const region = readTrimmed(env, "BEDROCK_REGION");
  const modelId = readTrimmed(env, "BEDROCK_MODEL_ID") ?? readTrimmed(env, "AI_MODEL_ID");
  if (!region || !modelId) return null;
  if (!REGION_PATTERN.test(region) || !MODEL_PATTERN.test(modelId)) return null;
  return Object.freeze({ region, modelId });
}
