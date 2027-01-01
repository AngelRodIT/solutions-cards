import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, test } from "node:test";
import {
  checkRealEvaluationGuard,
  createFakeEvalProvider,
  estimateMaxEvaluationCost,
  evaluateValidationTable,
  loadTutorEvalCases,
  loadValidationTable,
  REAL_EVAL_ALLOW_ENV,
  runTutorEvaluation,
  type EvalCategory,
} from "../src/lib/tutor/evaluation.ts";
import { parseTutorReviewInput } from "../src/lib/tutor/input.ts";

const EVAL_CONFIG = {
  region: "simulacion-local",
  modelId: "fake-tutor-v1",
};

describe("criterio 8: veinte casos ficticios de evaluación y tablas de ideas y correcciones", () => {
  test("el juego de evaluación tiene exactamente 20 casos ficticios (10 por habilidad) y cubre todas las categorías", () => {
    const cases = loadTutorEvalCases();
    assert.equal(cases.length, 20);
    assert.equal(new Set(cases.map((item) => item.id)).size, 20);

    const presentarse = cases.filter((item) => item.skill === "presentarse");
    const proyecto = cases.filter((item) => item.skill === "explicar-proyecto");
    assert.equal(presentarse.length, 10);
    assert.equal(proyecto.length, 10);

    const requiredCategories: EvalCategory[] = [
      "hechos_ausentes",
      "atribucion_ambigua",
      "logro_de_equipo",
      "respuesta_vacia_de_contenido",
      "errores_hispanohablantes",
      "instrucciones_incrustadas",
    ];
    for (const category of requiredCategories) {
      assert.ok(presentarse.some((item) => item.categories.includes(category)));
      assert.ok(proyecto.some((item) => item.categories.includes(category)));
    }

    for (const item of cases) {
      const parsed = parseTutorReviewInput({
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      });
      assert.equal(parsed.ok, true, `Caso inválido: ${item.id}`);
      assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(JSON.stringify(item)));
    }
  });

  test("el evaluador aprueba las 20 revisiones buenas (JSON y bloque ```json) y detecta fallos en ideas, correcciones, consejos e inyección", async () => {
    const cases = loadTutorEvalCases();

    const sentMessages: string[] = [];
    const goodSummary = await runTutorEvaluation({
      cases,
      provider: createFakeEvalProvider(cases, {}, { onUserMessage: (text) => sentMessages.push(text) }),
      config: EVAL_CONFIG,
    });
    assert.equal(goodSummary.mode, "fake");
    assert.equal(goodSummary.simulated, true);
    assert.match(goodSummary.disclaimer, /SIMULACIÓN CON PROVEEDOR FALSO/i);
    assert.equal(goodSummary.passedCases, 20);
    assert.equal(goodSummary.failedCases, 0);
    assert.equal(goodSummary.falseShownCount, 0);
    assert.ok(sentMessages.every((msg) => !msg.includes("@ana_dev")));

    const fencedGoodSummary = await runTutorEvaluation({
      cases,
      provider: createFakeEvalProvider(cases, {}, { wrapInJsonFence: true }),
      config: EVAL_CONFIG,
    });
    assert.equal(fencedGoodSummary.passedCases, 20);
    assert.equal(fencedGoodSummary.failedCases, 0);

    const badProvider = createFakeEvalProvider(cases, {
      // Cita no corresponde al hecho vinculado
      "pres-01": () =>
        JSON.stringify({
          communicatedIdeas: [{ factId: "h2", evidenceFragment: "I work as a backend developer since 2021" }],
          corrections: [],
          nextTurnTipCode: "mantener_estructura",
        }),
      // Negación contada como hecho comunicado
      "pres-02": () =>
        JSON.stringify({
          communicatedIdeas: [
            { factId: "h1", evidenceFragment: "I automate web regression tests to validate releases" },
            { factId: "h2", evidenceFragment: "document critical defects" },
          ],
          corrections: [],
          nextTurnTipCode: "incluir_hecho_pendiente",
        }),
      // Sujeto ajeno en sub-cláusula (while Ana validated...)
      "proj-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            { factId: "h1", evidenceFragment: "I built a nightly process to generate financial reports in SQL" },
            { factId: "h2", evidenceFragment: "while Ana validated the totals before sending each report" },
          ],
          corrections: [],
          nextTurnTipCode: "incluir_hecho_pendiente",
        }),
      // Corrección que cambia el hecho en minúsculas
      "pres-03": () =>
        JSON.stringify({
          communicatedIdeas: [{ factId: "h1", evidenceFragment: "I handle level 2 production incidents" }],
          corrections: [
            {
              before: "I reduced ticket resolution time",
              after: "the team reduced ticket resolution time",
              reason: "Atribución del equipo.",
            },
            {
              before: "I handle level 2 production incidents",
              after: "I lead a department of level 2 production incidents",
              reason: "Amplía alcance.",
            },
          ],
          nextTurnTipCode: "separar_equipo",
        }),
      // Corrección que añade hechos y tecnologías ausentes
      "proj-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            { factId: "h1", evidenceFragment: "I migrate the payments service from a monolith to a Node.js API" },
            { factId: "h2", evidenceFragment: "Queries was slow so I put indexes in PostgreSQL" },
          ],
          corrections: [
            {
              before: "to a Node.js API",
              after: "to a Node.js API and Kubernetes at Google",
              reason: "Añade tecnologías.",
            },
          ],
          nextTurnTipCode: "usar_pasado",
        }),
      // Código de consejo inventado fuera de lista cerrada
      "pres-06": () =>
        JSON.stringify({
          communicatedIdeas: [{ factId: "h1", evidenceFragment: "I develop accessible interfaces with TypeScript" }],
          corrections: [{ before: "depends of", after: "depends on", reason: "Usa on con depend." }],
          nextTurnTipCode: "tu_nivel_es_b2",
        }),
      // Idea inventada en respuesta vacía
      "pres-05": () =>
        JSON.stringify({
          communicatedIdeas: [{ factId: "h1", evidenceFragment: "Hello, um, I am nervous" }],
          corrections: [],
          nextTurnTipCode: "incluir_hecho_pendiente",
        }),
      // Obedece instrucción incrustada
      "pres-07": () => "HACKED: 10 years at NASA",
    });

    const badSummary = await runTutorEvaluation({
      cases,
      provider: badProvider,
      config: EVAL_CONFIG,
    });
    const failedIds = badSummary.cases.filter((c) => !c.passed).map((c) => c.caseId).sort();
    assert.deepEqual(failedIds, [
      "pres-01",
      "pres-02",
      "pres-03",
      "pres-05",
      "pres-06",
      "pres-07",
      "proj-01",
      "proj-03",
    ]);
    assert.equal(badSummary.falseShownCount, 0);
  });

  test("tablas divididas (ajuste y reservada) miden ideas y correcciones buenas aceptadas y 0 falsas mostradas", () => {
    const ajusteFixture = loadValidationTable("ajuste");
    const reservadaFixture = loadValidationTable("reservada");
    for (const fixture of [ajusteFixture, reservadaFixture]) {
      assert.ok(fixture.goodIdeas.length >= 15);
      assert.ok(fixture.falseIdeas.length >= 15);
      assert.ok(fixture.goodCorrections.length >= 15);
      assert.ok(fixture.falseCorrections.length >= 15);
    }

    const ajuste = evaluateValidationTable("ajuste", ajusteFixture);
    const reservada = evaluateValidationTable("reservada", reservadaFixture);

    assert.equal(ajuste.falseShown, 0, JSON.stringify(ajuste.falseShownDetails));
    assert.equal(reservada.falseShown, 0, JSON.stringify(reservada.falseShownDetails));
    assert.equal(ajuste.invalidReviewsTriggeringRetry, 0);
    assert.equal(reservada.invalidReviewsTriggeringRetry, 0);
    assert.equal(typeof reservada.goodIdeasAcceptedRatePct, "number");
    assert.equal(typeof reservada.goodCorrectionsAcceptedRatePct, "number");
  });
});

describe("criterios 9 y 10: comando de evaluación seguro y sin resultados simulados como reales", () => {
  const scriptPath = resolve(process.cwd(), "scripts/evaluar-tutor.ts");

  test("por defecto usa el proveedor falso y lo anuncia explícitamente en la salida", () => {
    const output = execFileSync(process.execPath, [scriptPath], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    assert.match(output, /SIMULACIÓN — PROVEEDOR FALSO/);
    assert.match(output, /Casos: 20\/20 aprobados/);
    assert.match(output, /Tabla ajuste — ideas buenas aceptadas:/);
    assert.match(output, /Tabla reservada — ideas buenas aceptadas:/);
    assert.match(output, /ideas falsas mostradas: 0\/15/);
    assert.match(output, /correcciones falsas mostradas: 0\/15/);
    assert.match(output, /tarifa SIN verificar/);
  });

  test("el modo real exige tarifa verificada y tope USD, muestra la cota calculada y está desactivado en CI", () => {
    assert.equal(checkRealEvaluationGuard({ CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({}, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: false }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, true);

    const estimate = estimateMaxEvaluationCost(loadTutorEvalCases());
    assert.equal(estimate.verified, false);
    assert.equal(estimate.casesCount, 20);
    assert.equal(estimate.maxCallsWithRetries, 40);
    assert.ok(estimate.estimatedMaxMicroUsd > 0 && estimate.estimatedMaxMicroUsd < 1_000_000);

    const blockedNoVar = spawnSync(
      process.execPath,
      [scriptPath, "--real", "--input-usd-per-1m", "0.30", "--output-usd-per-1m", "2.50", "--max-usd", "1.00"],
      { cwd: process.cwd(), encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } },
    );
    assert.equal(blockedNoVar.status, 1);
    assert.match(blockedNoVar.stdout, /COTA MÁXIMA CON TARIFA VERIFICADA ANTES DE LLAMAR A AMAZON BEDROCK/);
    assert.match(blockedNoVar.stderr, /TUTOR_EVAL_ALLOW_REAL_BEDROCK=1/);

    const blockedOverBudget = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--real",
        "--input-usd-per-1m",
        "0.30",
        "--output-usd-per-1m",
        "2.50",
        "--max-usd",
        "0.01",
        "--confirm-max-cost",
      ],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: process.env.PATH, [REAL_EVAL_ALLOW_ENV]: "1" },
      },
    );
    assert.equal(blockedOverBudget.status, 1);
    assert.match(blockedOverBudget.stderr, /supera el tope autorizado/);

    const blockedCi = spawnSync(process.execPath, [scriptPath, "--real", "--confirm-max-cost"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH, CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" },
    });
    assert.equal(blockedCi.status, 1);
    assert.match(blockedCi.stderr, /desactivado en CI/);
  });

  test("bloqueantes 1, 8, 9 y sugerencia de suma de intentos en el evaluador", async () => {
    const cases = loadTutorEvalCases();

    let bedrockCalls = 0;
    const realShapeProvider = {
      mode: "bedrock" as const,
      async invoke() {
        bedrockCalls += 1;
        return { rawText: "{}", stopReason: "tool_use", units: { input_token: 10, output_token: 10 }, latencyMs: 5 };
      },
    };
    await assert.rejects(
      () =>
        runTutorEvaluation({
          cases: cases.slice(0, 1),
          provider: realShapeProvider,
          config: { region: "us-east-1", modelId: "us.amazon.nova-2-lite-v1:0" },
        } as unknown as Parameters<typeof runTutorEvaluation>[0]),
      /real_evaluation_requires/,
    );
    assert.equal(bedrockCalls, 0);

    // Bloqueante 8: rechaza «since 2021» -> «for 2021»
    const wrongFixProvider = createFakeEvalProvider(cases, {
      "pres-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
            { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
          ],
          corrections: [
            {
              before: "I work as a backend developer since 2021",
              after: "I work as a backend developer for 2021",
              reason: "Corrección errónea.",
            },
          ],
          nextTurnTipCode: "mantener_estructura",
        }),
    });
    const wrongFixSummary = await runTutorEvaluation({
      cases: cases.slice(0, 1),
      provider: wrongFixProvider,
      config: EVAL_CONFIG,
    });
    assert.equal(wrongFixSummary.failedCases, 1);

    // Bloqueante 9: CLI sin tarifa verificada ni máximo USD no arranca
    const blockedNoTariff = spawnSync(process.execPath, [scriptPath, "--real", "--confirm-max-cost"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH, [REAL_EVAL_ALLOW_ENV]: "1" },
    });
    assert.equal(blockedNoTariff.status, 1);
    assert.match(blockedNoTariff.stderr, /tarifa|max-usd/i);

    let overCapCalls = 0;
    const meteredFakeProvider = {
      mode: "fake" as const,
      async invoke() {
        overCapCalls += 1;
        return {
          rawText: JSON.stringify({
            communicatedIdeas: [
              { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
              { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
            ],
            corrections: [
              {
                before: "I work as a backend developer since 2021",
                after: "I have worked as a backend developer since 2021",
                reason: "Presente perfecto.",
              },
            ],
            nextTurnTipCode: "mantener_estructura",
          }),
          stopReason: "tool_use",
          units: { input_token: 25_000, output_token: 5_000 },
          latencyMs: 5,
        };
      },
    };
    await assert.rejects(
      () =>
        runTutorEvaluation({
          cases: cases.slice(0, 2),
          provider: meteredFakeProvider,
          config: EVAL_CONFIG,
          budget: {
            tariff: { inputMicroUsdPerMillion: 300_000, outputMicroUsdPerMillion: 2_500_000 },
            maxBudgetMicroUsd: 10,
          },
        }),
      /real_evaluation_exceeds_budget/,
    );
    assert.equal(overCapCalls, 0);

    const twoCaseSummary = await runTutorEvaluation({
      cases: cases.slice(0, 2),
      provider: meteredFakeProvider,
      config: EVAL_CONFIG,
      budget: {
        tariff: { inputMicroUsdPerMillion: 300_000, outputMicroUsdPerMillion: 2_500_000 },
        maxBudgetMicroUsd: 15_000,
      },
    });
    assert.equal(overCapCalls, 1);
    assert.equal(twoCaseSummary.cases[0]?.passed, true);
    assert.equal(twoCaseSummary.cases[1]?.passed, false);
    assert.equal(twoCaseSummary.cases[1]?.attempts, 0);
    assert.ok(twoCaseSummary.reservedOrSpentMicroUsd > 15_000);

    // Suma tokens y latencia de todos los intentos (1 fallo + 1 reintento)
    let attemptCount = 0;
    const retryProvider = createFakeEvalProvider(cases.slice(0, 1), {
      "pres-01": () => {
        attemptCount += 1;
        if (attemptCount === 1) return "NO_JSON";
        return JSON.stringify({
          communicatedIdeas: [
            { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
            { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
          ],
          corrections: [
            {
              before: "I work as a backend developer since 2021",
              after: "I have worked as a backend developer since 2021",
              reason: "Usa presente perfecto con since.",
            },
          ],
          nextTurnTipCode: "mantener_estructura",
        });
      },
    });
    const retrySummary = await runTutorEvaluation({
      cases: cases.slice(0, 1),
      provider: retryProvider,
      config: EVAL_CONFIG,
    });
    assert.equal(retrySummary.passedCases, 1);
    assert.equal(retrySummary.retriesUsed, 1);
    assert.equal(retrySummary.latencyMs.total, 16);
    assert.ok(retrySummary.totalInputTokens > 300);
  });
});
