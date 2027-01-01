import { createBedrockTutorProvider } from "../src/lib/tutor/bedrock-provider.ts";
import { readTutorConfig, UNVERIFIED_CANDIDATE_REFERENCE } from "../src/lib/tutor/config.ts";
import {
  calculateRealEvaluationMaxCost,
  checkRealEvaluationGuard,
  createFakeEvalProvider,
  evaluateValidationTable,
  loadTutorEvalCases,
  REAL_EVAL_ALLOW_ENV,
  runTutorEvaluation,
  type RealEvaluationBudget,
} from "../src/lib/tutor/evaluation.ts";
import { createUsageService } from "../src/lib/usage/service.ts";
import { createBackendUsageStore } from "../src/lib/usage/store.ts";

function readFlagValue(argv: readonly string[], name: string): string | undefined {
  const prefix = `${name}=`;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
    if (arg === name && i + 1 < argv.length) return argv[i + 1];
  }
  return undefined;
}

function parsePositiveUsd(raw: string | undefined): number | null {
  if (!raw || raw.trim().length === 0) return null;
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

function parseArgs(argv: readonly string[]) {
  return {
    real: argv.includes("--real"),
    confirmMaxCost: argv.includes("--confirm-max-cost"),
    json: argv.includes("--json"),
    inputUsdPer1M: readFlagValue(argv, "--input-usd-per-1m") ?? process.env.TUTOR_EVAL_INPUT_USD_PER_1M,
    outputUsdPer1M: readFlagValue(argv, "--output-usd-per-1m") ?? process.env.TUTOR_EVAL_OUTPUT_USD_PER_1M,
    maxUsd: readFlagValue(argv, "--max-usd") ?? process.env.TUTOR_EVAL_MAX_USD,
  };
}

function parseRealBudget(args: ReturnType<typeof parseArgs>): RealEvaluationBudget | null {
  const inputUsd = parsePositiveUsd(args.inputUsdPer1M);
  const outputUsd = parsePositiveUsd(args.outputUsdPer1M);
  const maxUsd = parsePositiveUsd(args.maxUsd);
  if (inputUsd === null || outputUsd === null || maxUsd === null) return null;
  const inputMicroUsdPerMillion = Math.round(inputUsd * 1_000_000);
  const outputMicroUsdPerMillion = Math.round(outputUsd * 1_000_000);
  const maxBudgetMicroUsd = Math.floor(maxUsd * 1_000_000);
  if (inputMicroUsdPerMillion <= 0 || outputMicroUsdPerMillion <= 0 || maxBudgetMicroUsd <= 0) {
    return null;
  }
  return Object.freeze({
    tariff: Object.freeze({
      inputMicroUsdPerMillion,
      outputMicroUsdPerMillion,
    }),
    maxBudgetMicroUsd,
  });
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
    const ajusteTable = evaluateValidationTable("ajuste");
    const reservadaTable = evaluateValidationTable("reservada");

    if (args.json) {
      process.stdout.write(`${JSON.stringify({ summary, ajusteTable, reservadaTable }, null, 2)}\n`);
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
        `Métricas 20 casos — falsas mostradas: ${summary.falseShownCount}, ` +
          `revisiones inválidas con reintento: ${summary.invalidReviewsTriggeringRetry}\n`,
      );
      process.stdout.write(
        `Tabla ajuste — ideas buenas aceptadas: ${ajusteTable.goodIdeasAccepted}/${ajusteTable.goodIdeasTotal} (${ajusteTable.goodIdeasAcceptedRatePct}%), ` +
          `ideas falsas mostradas: ${ajusteTable.falseIdeasShown}/${ajusteTable.falseIdeasTotal} | ` +
          `correcciones buenas aceptadas: ${ajusteTable.goodCorrectionsAccepted}/${ajusteTable.goodCorrectionsTotal} (${ajusteTable.goodCorrectionsAcceptedRatePct}%), ` +
          `correcciones falsas mostradas: ${ajusteTable.falseCorrectionsShown}/${ajusteTable.falseCorrectionsTotal}\n`,
      );
      process.stdout.write(
        `Tabla reservada — ideas buenas aceptadas: ${reservadaTable.goodIdeasAccepted}/${reservadaTable.goodIdeasTotal} (${reservadaTable.goodIdeasAcceptedRatePct}%), ` +
          `ideas falsas mostradas: ${reservadaTable.falseIdeasShown}/${reservadaTable.falseIdeasTotal} | ` +
          `correcciones buenas aceptadas: ${reservadaTable.goodCorrectionsAccepted}/${reservadaTable.goodCorrectionsTotal} (${reservadaTable.goodCorrectionsAcceptedRatePct}%), ` +
          `correcciones falsas mostradas: ${reservadaTable.falseCorrectionsShown}/${reservadaTable.falseCorrectionsTotal}\n`,
      );
      process.stdout.write(
        `Formatos válidos: ${summary.validFormatCount}/${summary.sampleSize} | Reintentos: ${summary.retriesUsed}\n`,
      );
      process.stdout.write(
        `Tokens simulados: ${summary.totalInputTokens} entrada, ${summary.totalOutputTokens} salida | ` +
          `Latencia simulada media: ${summary.latencyMs.avg} ms\n`,
      );
      process.stdout.write(
        `Referencia simulada (tarifa SIN verificar, ${UNVERIFIED_CANDIDATE_REFERENCE.consultedDate}): ` +
          `USD ${summary.maxCostEstimate.estimatedMaxUsd} ` +
          `(${summary.maxCostEstimate.maxCallsWithRetries} llamadas máx., ` +
          `${summary.maxCostEstimate.maxInputTokensTotal} tokens entrada máx., ` +
          `${summary.maxCostEstimate.maxOutputTokensTotal} tokens salida máx.)\n`,
      );
      process.stdout.write(`Fuente de referencia: ${summary.maxCostEstimate.pricingSourceUrl}\n`);
    }
    // Punto 3: las referencias buenas omitidas se informan, no suspenden; falsas mostradas > 0 sí suspende.
    if (
      summary.failedCases > 0 ||
      summary.falseShownCount > 0 ||
      ajusteTable.falseShown > 0 ||
      reservadaTable.falseShown > 0
    ) {
      process.exitCode = 1;
    }
    return;
  }

  // Modo real: nunca usa precios de referencia; exige tarifa verificada y tope USD explícitos.
  const guardBeforeBudget = checkRealEvaluationGuard(process.env, { confirmMaxCost: true });
  if (process.env.CI === "true" || process.env.CI === "1" || process.env.GITHUB_ACTIONS === "true") {
    process.stderr.write(`Bloqueado: ${guardBeforeBudget.allowed ? "" : guardBeforeBudget.reason}\n`);
    process.exitCode = 1;
    return;
  }

  const budget = parseRealBudget(args);
  if (budget === null) {
    process.stderr.write(
      "Bloqueado: el modo real exige tarifa verificada y máximo USD explícitos " +
        "(--input-usd-per-1m, --output-usd-per-1m y --max-usd, o TUTOR_EVAL_INPUT_USD_PER_1M / " +
        "TUTOR_EVAL_OUTPUT_USD_PER_1M / TUTOR_EVAL_MAX_USD). Los precios de referencia no se usan en modo real.\n",
    );
    process.exitCode = 1;
    return;
  }

  const config = readTutorConfig(process.env);
  const estimate = calculateRealEvaluationMaxCost(
    cases,
    config?.modelId ?? "modelo-por-verificar",
    budget.tariff,
  );
  const maxUsdLabel = (budget.maxBudgetMicroUsd / 1_000_000).toFixed(6);

  process.stdout.write("========================================================================\n");
  process.stdout.write("COTA MÁXIMA CON TARIFA VERIFICADA ANTES DE LLAMAR A AMAZON BEDROCK\n");
  process.stdout.write("========================================================================\n");
  process.stdout.write(
    `Casos: ${estimate.casesCount} | Llamadas máximas (con 1 reintento): ${estimate.maxCallsWithRetries}\n`,
  );
  process.stdout.write(
    `Cota máxima de tokens: ${estimate.maxInputTokensTotal} entrada, ${estimate.maxOutputTokensTotal} salida\n`,
  );
  process.stdout.write(
    `Cota máxima calculada: USD ${estimate.estimatedMaxUsd} | Tope autorizado: USD ${maxUsdLabel}\n`,
  );

  if (estimate.estimatedMaxMicroUsd > budget.maxBudgetMicroUsd) {
    process.stderr.write(
      `Bloqueado: la cota máxima calculada (USD ${estimate.estimatedMaxUsd}) supera el tope autorizado (USD ${maxUsdLabel}).\n`,
    );
    process.exitCode = 1;
    return;
  }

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
    budget,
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
