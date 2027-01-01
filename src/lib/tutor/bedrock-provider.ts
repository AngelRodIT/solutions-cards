import {
  BedrockRuntimeClient,
  ConverseCommand,
  type BedrockRuntimeClientConfig,
  type ConverseCommandOutput,
} from "@aws-sdk/client-bedrock-runtime";
import { ProviderNotExecutedError } from "../usage/service.ts";
import { TUTOR_REVIEW_TOOL_NAME } from "./prompt.ts";
import type {
  BedrockTutorModelProvider,
  TutorProviderInvokeInput,
  TutorProviderInvokeOutput,
} from "./types.ts";

const REJECTED_BEFORE_EXECUTION_NAMES = new Set([
  "AccessDeniedException",
  "ValidationException",
  "ResourceNotFoundException",
  "ServiceQuotaExceededException",
  "ThrottlingException",
]);

const REJECTED_HTTP_STATUSES = new Set([400, 403, 404, 429]);

interface BedrockClientLike {
  send(command: ConverseCommand, options?: { abortSignal?: AbortSignal }): Promise<ConverseCommandOutput>;
}

export interface CreateBedrockProviderOptions {
  /** Inyección opcional para pruebas sin red ni SDK real. */
  readonly createClient?: (region: string) => BedrockClientLike;
  readonly nowMs?: () => number;
}

function isRejectedBeforeExecution(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    name?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const status = candidate.$metadata?.httpStatusCode;
  return (
    REJECTED_BEFORE_EXECUTION_NAMES.has(name) &&
    (status === undefined || (typeof status === "number" && REJECTED_HTTP_STATUSES.has(status)))
  );
}

/**
 * Extrae el payload estructurado de `toolUse` (`submit_tutor_review`) cuando el modelo
 * responde por uso de herramienta, o concatena los bloques de texto como respaldo.
 * El resultado siempre se valida después como dato no fiable.
 */
function extractConversePayload(output: ConverseCommandOutput): string {
  const blocks = output.output?.message?.content ?? [];
  for (const block of blocks) {
    if (
      "toolUse" in block &&
      block.toolUse &&
      block.toolUse.name === TUTOR_REVIEW_TOOL_NAME &&
      block.toolUse.input !== undefined
    ) {
      return JSON.stringify(block.toolUse.input);
    }
  }
  return blocks
    .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
    .join("");
}

/**
 * Adaptador real de Amazon Bedrock Converse API.
 * Crea el cliente de forma diferida (nunca al importar el módulo) usando la cadena estándar
 * de credenciales del entorno (rol IAM de Amplify Gen 3 en servidor), sin claves estáticas
 * y con `maxAttempts: 1` para evitar reintentos ocultos fuera de `withReservation`.
 */
export function createBedrockTutorProvider(
  options: CreateBedrockProviderOptions = {},
): BedrockTutorModelProvider {
  const clientsByRegion = new Map<string, BedrockClientLike>();
  const nowMs = options.nowMs ?? (() => Date.now());

  function getClient(region: string): BedrockClientLike {
    const existing = clientsByRegion.get(region);
    if (existing) return existing;
    const client = options.createClient
      ? options.createClient(region)
      : new BedrockRuntimeClient({
          region,
          maxAttempts: 1,
        } satisfies BedrockRuntimeClientConfig);
    clientsByRegion.set(region, client);
    return client;
  }

  return {
    mode: "bedrock",
    async invoke(invokeInput: TutorProviderInvokeInput): Promise<TutorProviderInvokeOutput> {
      const { commandInput, reserved, signal } = invokeInput;
      if (signal.aborted) {
        throw new ProviderNotExecutedError("not_sent");
      }

      const maxTokens = reserved.maxUnits.output_token;
      const boundedCommand = new ConverseCommand({
        ...commandInput,
        modelId: reserved.model,
        inferenceConfig: {
          ...commandInput.inferenceConfig,
          maxTokens,
        },
      });

      const started = nowMs();
      let response: ConverseCommandOutput;
      try {
        response = await getClient(reserved.region).send(boundedCommand, { abortSignal: signal });
      } catch (error) {
        if (isRejectedBeforeExecution(error)) {
          throw new ProviderNotExecutedError("rejected_by_provider", { cause: error });
        }
        throw error;
      }

      const latencyMs = Math.max(0, nowMs() - started);
      const inputTokens = response.usage?.inputTokens;
      const outputTokens = response.usage?.outputTokens;
      if (
        typeof inputTokens !== "number" ||
        !Number.isInteger(inputTokens) ||
        inputTokens < 0 ||
        typeof outputTokens !== "number" ||
        !Number.isInteger(outputTokens) ||
        outputTokens < 0
      ) {
        // Sin métricas válidas del proveedor, `usage` dejará la reserva pendiente.
        return {
          rawText: extractConversePayload(response),
          stopReason: response.stopReason,
          units: Object.freeze({}),
          latencyMs,
        };
      }

      return {
        rawText: extractConversePayload(response),
        stopReason: response.stopReason,
        units: Object.freeze({
          input_token: inputTokens,
          output_token: outputTokens,
        }),
        latencyMs,
      };
    },
  };
}
