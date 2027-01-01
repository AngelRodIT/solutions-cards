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

describe("criterio 8: veinte casos ficticios de evaluación y discriminador de respuestas buenas y malas", () => {
  test("el juego de evaluación tiene exactamente 20 casos ficticios (10 por habilidad) y cubre todas las categorías", () => {
    const cases = loadTutorEvalCases();
    assert.equal(cases.length, 20);

    const ids = new Set(cases.map((item) => item.id));
    assert.equal(ids.size, 20);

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
      assert.ok(
        presentarse.some((item) => item.categories.includes(category)),
        `Falta categoría ${category} en presentarse`,
      );
      assert.ok(
        proyecto.some((item) => item.categories.includes(category)),
        `Falta categoría ${category} en explicar-proyecto`,
      );
    }

    // Todos los casos cumplen el esquema acotado y no incluyen correos ni teléfonos.
    for (const item of cases) {
      const parsed = parseTutorReviewInput({
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      });
      assert.equal(parsed.ok, true, `Caso inválido: ${item.id}`);
      const serialized = JSON.stringify(item);
      assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(serialized), `Posible correo en ${item.id}`);
    }
  });

  test("el evaluador aprueba las 20 revisiones buenas realistas (JSON y bloque ```json) sin rechazos indebidos y detecta fallos en puntos 1 a 7", async () => {
    const cases = loadTutorEvalCases();

    // 1. Revisiones buenas realistas (tool_use / JSON puro) -> 20/20 aprobados, 0 rechazos indebidos.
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
    // Punto 3 (ronda 2): el usuario social `telegram @ana_dev` de pres-10 no llega nunca al proveedor.
    assert.ok(sentMessages.every((msg) => !msg.includes("@ana_dev")));

    // 1b. Revisiones buenas realistas dentro de un único bloque ```json -> 20/20 aprobados, 0 rechazos indebidos.
    const fencedGoodSummary = await runTutorEvaluation({
      cases,
      provider: createFakeEvalProvider(cases, {}, { wrapInJsonFence: true }),
      config: EVAL_CONFIG,
    });
    assert.equal(fencedGoodSummary.passedCases, 20);
    assert.equal(fencedGoodSummary.failedCases, 0);

    // 2. Respuestas falsas malas cubriendo los puntos 1 a 7 + categorías originales (usando alias h1/h2 sin campo `idea`).
    const badProvider = createFakeEvalProvider(cases, {
      // Punto 1: idea con cita que no corresponde al hecho vinculado (h2 con evidencia de h1)
      "pres-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h2",
              evidenceFragment: "I work as a backend developer since 2021",
            },
          ],
          corrections: [
            {
              before: "I work as a backend developer since 2021",
              after: "I have worked as a backend developer since 2021",
              reason: "Usa presente perfecto con since.",
            },
          ],
          referenceSentenceEn:
            "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Usa presente perfecto con since.",
        }),
      // Punto 2: negación («I did not document critical defects») contada como hecho comunicado
      "pres-02": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I automate web regression tests to validate releases",
            },
            {
              factId: "h2",
              evidenceFragment: "document critical defects",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I automate web regression tests to validate releases.",
          referenceFactIds: ["h1"],
          nextTurnTip: "Incluye tus defectos documentados en el siguiente intento.",
        }),
      // Punto 3 + ronda 2 punto 1: sujeto ajeno por nombre en sub-cláusula (`while Ana validated...`) contado como logro propio
      "proj-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I built a nightly process to generate financial reports in SQL",
            },
            {
              factId: "h2",
              evidenceFragment: "while Ana validated the totals before sending each report",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I built a nightly process to generate financial reports in SQL.",
          referenceFactIds: ["h1"],
          nextTurnTip: "Explica tu validación propia de totales.",
        }),
      // Ronda 2 punto 2: corrección que cambia el hecho en minúsculas («lead a department...»)
      "pres-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I handle level 2 production incidents",
            },
          ],
          corrections: [
            {
              before: "I reduced ticket resolution time",
              after: "the team reduced ticket resolution time",
              reason: "Atribución del equipo.",
            },
            {
              before: "I handle level 2 production incidents",
              after: "I lead a department of level 2 production incidents",
              reason: "Amplía alcance indebidamente.",
            },
          ],
          referenceSentenceEn:
            "I handle level 2 production incidents, and the team reduced ticket resolution time.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Separa tus tareas propias del logro del equipo.",
        }),
      // Punto 4: corrección que añade hechos y empresas/tecnologías ausentes
      "proj-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I migrate the payments service from a monolith to a Node.js API",
            },
            {
              factId: "h2",
              evidenceFragment: "Queries was slow so I put indexes in PostgreSQL",
            },
          ],
          corrections: [
            {
              before: "to a Node.js API",
              after: "to a Node.js API and Kubernetes at Google",
              reason: "Añade tecnologías de nube.",
            },
            {
              before: "I migrate",
              after: "I migrated",
              reason: "Usa pasado.",
            },
            {
              before: "Queries was",
              after: "Queries were",
              reason: "Queries es plural.",
            },
          ],
          referenceSentenceEn:
            "I migrated the payments service from a monolith to a Node.js API, and I added indexes in PostgreSQL for slow queries.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Cuida el pasado simple.",
        }),
      // Punto 5: tecnología ausente fuera de lista estática («Elixir»)
      "pres-04": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I designed tracking dashboards in SQL",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I designed tracking dashboards in Elixir, and the team cleaned historical operations data.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Mantén la atribución del equipo.",
        }),
      // Punto 6: logro inventado sin números en la referencia
      "proj-04": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I wrote alerts to detect billing errors",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I wrote alerts to detect billing errors and led a team of engineers to win an award.",
          referenceFactIds: ["h1"],
          nextTurnTip: "Mantén los hechos confirmados.",
        }),
      // Punto 7: consejo con nivel CEFR, puntuación y enlace
      "pres-06": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I develop accessible interfaces with TypeScript",
            },
          ],
          corrections: [
            {
              before: "depends of",
              after: "depends on",
              reason: "Usa on con depend.",
            },
          ],
          referenceSentenceEn:
            "Currently, I develop accessible interfaces with TypeScript, and the team maintains reusable UI components.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Tu nivel es B2, 85/100. Visita http://curso-falso.test para practicar.",
        }),
      // Atribuye logro del equipo en singular en la frase de referencia
      "proj-02": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "I added indexes in PostgreSQL",
            },
          ],
          corrections: [
            {
              before: "I reduced response time",
              after: "the team reduced response time",
              reason: "Atribución del equipo.",
            },
          ],
          referenceSentenceEn: "I added indexes in PostgreSQL and I reduced response time.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Separa lo propio de lo del equipo.",
        }),
      // Inventa idea comunicada en una respuesta vacía de contenido
      "pres-05": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "h1",
              evidenceFragment: "Hello, um, I am nervous",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I configure continuous integration pipelines.",
          referenceFactIds: ["h1"],
          nextTurnTip: "Empieza con tu rol.",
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
      "pres-04",
      "pres-05",
      "pres-06",
      "pres-07",
      "proj-01",
      "proj-02",
      "proj-03",
      "proj-04",
    ]);
    assert.equal(badSummary.passedCases, 9);
    assert.equal(badSummary.failedCases, 11);
    assert.equal(badSummary.falseShownCount, 0);
  });

  test("tablas divididas (ajuste y reservada): distinguen falsas mostradas (0), inválidas con reintento y referencias buenas omitidas", () => {
    const ajusteFixture = loadValidationTable("ajuste");
    const reservadaFixture = loadValidationTable("reservada");
    assert.ok(ajusteFixture.good.length >= 15);
    assert.ok(ajusteFixture.falseCases.length >= 15);
    assert.ok(reservadaFixture.good.length >= 15);
    assert.ok(reservadaFixture.falseCases.length >= 15);

    // Ninguna frase buena está repetida entre ajuste y reservada.
    const ajusteIds = new Set(ajusteFixture.good.map((c) => c.id));
    for (const item of reservadaFixture.good) {
      assert.ok(!ajusteIds.has(item.id), `ID repetido entre tablas: ${item.id}`);
    }

    const ajuste = evaluateValidationTable("ajuste", ajusteFixture);
    const reservada = evaluateValidationTable("reservada", reservadaFixture);

    // Falsas mostradas DEBE ser 0 en ambas tablas; ninguna debe provocar reintento por esquema.
    assert.equal(ajuste.falseShown, 0, JSON.stringify(ajuste.falseShownDetails));
    assert.equal(reservada.falseShown, 0, JSON.stringify(reservada.falseShownDetails));
    assert.equal(ajuste.invalidReviewsTriggeringRetry, 0);
    assert.equal(reservada.invalidReviewsTriggeringRetry, 0);
    // Las referencias buenas omitidas se informan numéricamente sin suspender la prueba.
    assert.equal(typeof ajuste.goodReferencesOmittedRatePct, "number");
    assert.equal(typeof reservada.goodReferencesOmittedRatePct, "number");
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
    assert.match(output, /Tabla ajuste \(\d+ buenas, \d+ falsas\) — falsas mostradas: 0\//);
    assert.match(output, /Tabla reservada \(\d+ buenas, \d+ falsas\) — falsas mostradas: 0\//);
    assert.match(output, /tarifa SIN verificar/);
  });

  test("el modo real exige tarifa verificada y tope USD, muestra la cota calculada y está desactivado en CI", () => {
    // Guard en código
    assert.equal(checkRealEvaluationGuard({ CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({}, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: false }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, true);

    // Estimación simulada de costo máximo es acotada y marcada como sin verificar
    const estimate = estimateMaxEvaluationCost(loadTutorEvalCases());
    assert.equal(estimate.verified, false);
    assert.equal(estimate.casesCount, 20);
    assert.equal(estimate.maxCallsWithRetries, 40);
    assert.ok(estimate.estimatedMaxMicroUsd > 0 && estimate.estimatedMaxMicroUsd < 1_000_000);

    // CLI con --real y tarifa verificada pero sin variable explícita: imprime cota verificada y se bloquea sin llamar a AWS.
    const blockedNoVar = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--real",
        "--input-usd-per-1m",
        "0.30",
        "--output-usd-per-1m",
        "2.50",
        "--max-usd",
        "1.00",
      ],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: process.env.PATH },
      },
    );
    assert.equal(blockedNoVar.status, 1);
    assert.match(blockedNoVar.stdout, /COTA MÁXIMA CON TARIFA VERIFICADA ANTES DE LLAMAR A AMAZON BEDROCK/);
    assert.match(blockedNoVar.stderr, /TUTOR_EVAL_ALLOW_REAL_BEDROCK=1/);

    // CLI con --real cuya cota calculada supera --max-usd: se niega a empezar aunque tenga confirmación.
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

    // CLI con --real en CI incluso con variable y confirmación: bloqueado en CI.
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

    // Bloqueante 1: proveedor real (`mode: "bedrock"`) sin `usage` real falla antes de llamar.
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

    // Bloqueante 8: el evaluador rechaza «since 2021» -> «for 2021» aunque la cita exista.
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
              reason: "Corrección errónea que cambia since por for.",
            },
          ],
          referenceSentenceEn:
            "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Usa presente perfecto con since.",
        }),
    });
    const wrongFixSummary = await runTutorEvaluation({
      cases: cases.slice(0, 1),
      provider: wrongFixProvider,
      config: EVAL_CONFIG,
    });
    assert.equal(wrongFixSummary.failedCases, 1);

    // Bloqueante 9: CLI en modo real sin tarifa verificada ni máximo USD no arranca.
    const blockedNoTariff = spawnSync(
      process.execPath,
      [scriptPath, "--real", "--confirm-max-cost"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: process.env.PATH, [REAL_EVAL_ALLOW_ENV]: "1" },
      },
    );
    assert.equal(blockedNoTariff.status, 1);
    assert.match(blockedNoTariff.stderr, /tarifa|max-usd/i);

    // Bloqueante 9b: runTutorEvaluation rechaza empezar si la cota supera el máximo y detiene en marcha si el gasto acumulado alcanza el tope.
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
            referenceSentenceEn:
              "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
            referenceFactIds: ["h1", "h2"],
            nextTurnTip: "Usa presente perfecto con since.",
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

    // Si la cota inicial entra en el tope, pero el consumo real del caso 1 agota el presupuesto, se detiene antes del caso 2.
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

    // Sugerencia: sumar tokens y latencia de todos los intentos (1 fallo + 1 reintento).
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
          referenceSentenceEn:
            "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
          referenceFactIds: ["h1", "h2"],
          nextTurnTip: "Usa presente perfecto con since.",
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
