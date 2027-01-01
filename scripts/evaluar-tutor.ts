import { createBedrockTutorProvider } from "../src/lib/tutor/bedrock-provider.ts";
import { readTutorConfig, UNVERIFIED_CANDIDATE_REFERENCE } from "../src/lib/tutor/config.ts";
import {
  checkRealEvaluationGuard,
  createFakeEvalProvider,
  estimateMaxEvaluationCost,
  loadTutorEvalCases,
  REAL_EVAL_ALLOW_ENV,
  runTutorEvaluation,
} from "../src/lib/tutor/evaluation.ts";
import { createUsageService } from "../src/lib/usage/service.ts";
import { createBackendUsageStore } from "../src/lib/usage/store.ts";

function parseArgs(argv: readonly string[]) {
  return {
    real: argv.includes("--real"),
    confirmMaxCost: argv.includes("--confirm-max-cost"),
    json: argv.includes("--json"),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cases = loadTutorEvalCases();

  if (!args.real) {
    const config = {
      region: "simulacion-local",
      modelId: "fake-tutor-v1",
    };
    const summary = await runTutorEvaluation({
      cases,
      provider: createFakeEvalProvider(cases),
      config,
    });

    if (args.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write("========================================================================\n");
      process.stdout.write("[SIMULACIÓN — PROVEEDOR FALSO] Ningún resultado proviene de Amazon Bedrock.\n");
      process.stdout.write("========================================================================\n");
      process.stdout.write(
        `Casos: ${summary.passedCases}/${summary.sampleSize} aprobados ` +
          `(presentarse: ${summary.bySkill.presentarse.passed}/${summary.bySkill.presentarse.total}, ` +
          `explicar-proyecto: ${summary.bySkill["explicar-proyecto"].passed}/${summary.bySkill["explicar-proyecto"].total})\n`,
      );
      process.stdout.write(
        `Formatos válidos: ${summary.validFormatCount}/${summary.sampleSize} | Reintentos: ${summary.retriesUsed}\n`,
      );
      process.stdout.write(
        `Tokens simulados: ${summary.totalInputTokens} entrada, ${summary.totalOutputTokens} salida | ` +
          `Latencia simulada media: ${summary.latencyMs.avg} ms\n`,
      );
      process.stdout.write(
        `Costo máximo estimado para evaluación real (tarifa SIN verificar, ${UNVERIFIED_CANDIDATE_REFERENCE.consultedDate}): ` +
          `USD ${summary.maxCostEstimate.estimatedMaxUsd} ` +
          `(${summary.maxCostEstimate.maxCallsWithRetries} llamadas máx., ` +
          `${summary.maxCostEstimate.maxInputTokensTotal} tokens entrada máx., ` +
          `${summary.maxCostEstimate.maxOutputTokensTotal} tokens salida máx.)\n`,
      );
      process.stdout.write(`Fuente de referencia: ${summary.maxCostEstimate.pricingSourceUrl}\n`);
    }
    if (summary.failedCases > 0) {
      process.exitCode = 1;
    }
    return;
  }

  // Modo real: siempre mostrar costo máximo antes de cualquier comprobación o llamada.
  const config = readTutorConfig(process.env);
  const estimate = estimateMaxEvaluationCost(
    cases,
    config?.modelId ?? UNVERIFIED_CANDIDATE_REFERENCE.candidateModelIds[0],
  );
  process.stdout.write("========================================================================\n");
  process.stdout.write("ESTIMACIÓN DE COSTO MÁXIMO ANTES DE LLAMAR A AMAZON BEDROCK (MODO REAL)\n");
  process.stdout.write("========================================================================\n");
  process.stdout.write(
    `Casos: ${estimate.casesCount} | Llamadas máximas (con 1 reintento): ${estimate.maxCallsWithRetries}\n`,
  );
  process.stdout.write(
    `Cota máxima de tokens: ${estimate.maxInputTokensTotal} entrada, ${estimate.maxOutputTokensTotal} salida\n`,
  );
  process.stdout.write(
    `Costo máximo estimado (tarifa de referencia SIN verificar): USD ${estimate.estimatedMaxUsd}\n`,
  );
  process.stdout.write(`Fuente consultada (${estimate.consultedDate}): ${estimate.pricingSourceUrl}\n`);

  const guard = checkRealEvaluationGuard(process.env, { confirmMaxCost: args.confirmMaxCost });
  if (!guard.allowed) {
    process.stderr.write(`Bloqueado: ${guard.reason}\n`);
    process.exitCode = 1;
    return;
  }

  if (config === null) {
    process.stderr.write(
      "Bloqueado: faltan BEDROCK_REGION y BEDROCK_MODEL_ID (o AI_MODEL_ID) válidos en el entorno.\n",
    );
    process.exitCode = 1;
    return;
  }

  const backendUrl = process.env.AMPLIFY_BACKEND_URL?.trim();
  const secret = process.env.USAGE_SESSION_SECRET;
  if (!backendUrl || !secret) {
    process.stderr.write(
      `Bloqueado: el modo real requiere AMPLIFY_BACKEND_URL, USAGE_SESSION_SECRET y tarifa verificada además de ${REAL_EVAL_ALLOW_ENV}=1.\n`,
    );
    process.exitCode = 1;
    return;
  }

  const usage = createUsageService({
    store: createBackendUsageStore(backendUrl),
    secret,
  });

  const summary = await runTutorEvaluation({
    cases,
    provider: createBedrockTutorProvider(),
    config,
    usage,
  });

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (summary.failedCases > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Error en evaluación del tutor: ${error instanceof Error ? error.message : "desconocido"}\n`);
  process.exitCode = 1;
});
