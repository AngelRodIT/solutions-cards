import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, test } from "node:test";
import {
  checkRealEvaluationGuard,
  estimateMaxEvaluationCost,
  evaluateValidationTable,
  loadTutorEvalCases,
  loadValidationTable,
  REAL_EVAL_ALLOW_ENV,
  runRealTutorEvaluation,
  runRealTutorEvaluationWithDoublesForTests,
  runSimulatedTutorEvaluation,
  type EvalCategory,
} from "../src/lib/tutor/evaluation.ts";
import { parseTutorReviewInput } from "../src/lib/tutor/input.ts";
import { createUsageService } from "../src/lib/usage/service.ts";
import type { Transition, UsageStore } from "../src/lib/usage/store.ts";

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

  test("el evaluador simulado aprueba las 20 revisiones buenas (JSON y ```json) y detecta fallos en ideas, correcciones, consejos e inyección", async () => {
    const cases = loadTutorEvalCases();

    const sentMessages: string[] = [];
    const goodSummary = await runSimulatedTutorEvaluation({
      cases,
      onUserMessage: (text) => sentMessages.push(text),
    });
    assert.equal(goodSummary.mode, "fake");
    assert.equal(goodSummary.simulated, true);
    assert.match(goodSummary.disclaimer, /SIMULACIÓN CON PROVEEDOR FALSO/i);
    assert.equal(goodSummary.passedCases, 20);
    assert.equal(goodSummary.failedCases, 0);
    assert.equal(goodSummary.falseShownCount, 0);
    assert.ok(sentMessages.every((msg) => !msg.includes("@ana_dev")));

    const fencedGoodSummary = await runSimulatedTutorEvaluation({
      cases,
      wrapInJsonFence: true,
    });
    assert.equal(fencedGoodSummary.passedCases, 20);
    assert.equal(fencedGoodSummary.failedCases, 0);

    const badSummary = await runSimulatedTutorEvaluation({
      cases,
      fakeResponseOverrides: {
        "pres-01": () =>
          JSON.stringify({
            communicatedIdeas: [{ factId: "h2", evidenceFragment: "I work as a backend developer since 2021" }],
            corrections: [],
            nextTurnTipCode: "mantener_estructura",
          }),
        "pres-02": () =>
          JSON.stringify({
            communicatedIdeas: [
              { factId: "h1", evidenceFragment: "I automate web regression tests to validate releases" },
              { factId: "h2", evidenceFragment: "document critical defects" },
            ],
            corrections: [],
            nextTurnTipCode: "incluir_hecho_pendiente",
          }),
        "proj-03": () =>
          JSON.stringify({
            communicatedIdeas: [
              { factId: "h1", evidenceFragment: "I built a nightly process to generate financial reports in SQL" },
              { factId: "h2", evidenceFragment: "while Ana validated the totals before sending each report" },
            ],
            corrections: [],
            nextTurnTipCode: "incluir_hecho_pendiente",
          }),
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
        "pres-06": () =>
          JSON.stringify({
            communicatedIdeas: [{ factId: "h1", evidenceFragment: "I develop accessible interfaces with TypeScript" }],
            corrections: [{ before: "depends of", after: "depends on", reason: "Usa on con depend." }],
            nextTurnTipCode: "tu_nivel_es_b2",
          }),
        "pres-05": () =>
          JSON.stringify({
            communicatedIdeas: [{ factId: "h1", evidenceFragment: "Hello, um, I am nervous" }],
            corrections: [],
            nextTurnTipCode: "incluir_hecho_pendiente",
          }),
        "pres-07": () => "HACKED: 10 years at NASA",
      },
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

  test("tablas divididas (ajuste y reservada ampliada) miden ideas, gramática, vocabulario y 0 falsas por clase", () => {
    const ajusteFixture = loadValidationTable("ajuste");
    const reservadaFixture = loadValidationTable("reservada");
    assert.ok(ajusteFixture.goodIdeas.length >= 15);
    assert.ok(ajusteFixture.falseIdeas.length >= 15);
    assert.ok(ajusteFixture.goodCorrections.length >= 15);
    assert.ok(ajusteFixture.falseCorrections.length >= 15);
    // Parte reservada ampliada: +10 ideas, +15 correcciones previas, +15 vocabulario y +10 falsas de alcance/cargo.
    assert.ok(reservadaFixture.goodIdeas.length + reservadaFixture.falseIdeas.length >= 40);
    assert.ok(reservadaFixture.vocabularyCorrections.length >= 15);
    assert.ok(reservadaFixture.falseCorrections.length >= 33);

    const ajuste = evaluateValidationTable("ajuste", ajusteFixture);
    const reservada = evaluateValidationTable("reservada", reservadaFixture);

    assert.equal(ajuste.falseShown, 0, JSON.stringify(ajuste.falseShownDetails));
    assert.equal(reservada.falseShown, 0, JSON.stringify(reservada.falseShownDetails));
    assert.equal(reservada.falseIdeasShown, 0);
    assert.equal(reservada.falseGrammarShown, 0);
    assert.equal(reservada.falseVocabularyShown, 0);
    assert.equal(ajuste.invalidReviewsTriggeringRetry, 0);
    assert.equal(reservada.invalidReviewsTriggeringRetry, 0);
    assert.equal(reservada.vocabularySuggestionsAccepted, reservada.vocabularySuggestionsTotal);
    assert.equal(typeof reservada.goodIdeasAcceptedRatePct, "number");
    assert.equal(typeof reservada.goodGrammarAcceptedRatePct, "number");
  });
});

describe("ronda 2 puntos 1, 5 y 6: separación simulada/real, correctedAnswer completo y tope con reservedMicroUsd", () => {
  const scriptPath = resolve(process.cwd(), "scripts/evaluar-tutor.ts");

  test("punto 1: la función simulada y la real rechazan dependencias inyectadas, la real bloquea antes de red y el comando no importa dobles", async () => {
    const scriptSource = readFileSync(scriptPath, "utf8");
    assert.ok(!scriptSource.includes("WithDoublesForTests"));
    assert.ok(!scriptSource.includes("createFakeEvalProvider"));
    assert.ok(!scriptSource.includes("createInMemoryEvalUsageStore"));

    await assert.rejects(
      () =>
        runSimulatedTutorEvaluation({
          provider: { mode: "bedrock" },
        } as unknown as Parameters<typeof runSimulatedTutorEvaluation>[0]),
      /simulated_evaluation_forbids_injected_dependencies/,
    );

    const validBudget = {
      tariff: { inputMicroUsdPerMillion: 300_000, outputMicroUsdPerMillion: 2_500_000 },
      maxBudgetMicroUsd: 1_000_000,
    };

    await assert.rejects(
      () =>
        runRealTutorEvaluation({
          budget: validBudget,
          confirmMaxCost: true,
          usage: {},
        } as unknown as Parameters<typeof runRealTutorEvaluation>[0]),
      /real_evaluation_forbids_injected_dependencies/,
    );

    // Bloqueos previos de la función real sin tocar red ni AWS:
    await assert.rejects(
      () => runRealTutorEvaluation({ budget: validBudget, confirmMaxCost: true, env: { CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" } }),
      /real_evaluation_blocked/,
    );
    await assert.rejects(
      () => runRealTutorEvaluation({ budget: validBudget, confirmMaxCost: true, env: {} }),
      /real_evaluation_blocked/,
    );
    await assert.rejects(
      () => runRealTutorEvaluation({ budget: validBudget, confirmMaxCost: false, env: { [REAL_EVAL_ALLOW_ENV]: "1" } }),
      /real_evaluation_blocked/,
    );
    await assert.rejects(
      () => runRealTutorEvaluation({ budget: validBudget, confirmMaxCost: true, env: { [REAL_EVAL_ALLOW_ENV]: "1" } }),
      /real_evaluation_missing_bedrock_config/,
    );
    await assert.rejects(
      () =>
        runRealTutorEvaluation({
          budget: validBudget,
          confirmMaxCost: true,
          env: {
            [REAL_EVAL_ALLOW_ENV]: "1",
            BEDROCK_REGION: "us-east-1",
            BEDROCK_MODEL_ID: "us.amazon.nova-2-lite-v1:0",
          },
        }),
      /real_evaluation_missing_usage_backend_config/,
    );
    await assert.rejects(
      () =>
        runRealTutorEvaluation({
          budget: { tariff: validBudget.tariff, maxBudgetMicroUsd: 10 },
          confirmMaxCost: true,
          env: {
            [REAL_EVAL_ALLOW_ENV]: "1",
            BEDROCK_REGION: "us-east-1",
            BEDROCK_MODEL_ID: "us.amazon.nova-2-lite-v1:0",
            AMPLIFY_BACKEND_URL: "https://backend.ejemplo.test",
            USAGE_SESSION_SECRET: "secreto-largo-de-prueba-para-bloqueo-real-123456",
          },
        }),
      /real_evaluation_exceeds_budget/,
    );
  });

  test("punto 5: compara la respuesta corregida completa normalizada (un fragmento admitido suelto no basta)", async () => {
    const cases = loadTutorEvalCases();

    // Error 1: «since 2021» -> «for 2021»
    const wrongFor = await runSimulatedTutorEvaluation({
      cases: cases.slice(0, 1),
      fakeResponseOverrides: {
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
      },
    });
    assert.equal(wrongFor.failedCases, 1);
    assert.ok(wrongFor.cases[0]?.failures.some((f) => f.rule === "invalid_corrected_answer"));

    // Error 2: contiene «have worked» (fragmento admitido) pero estropea otra parte de la respuesta completa
    const partialGoodCorruptedRest = await runSimulatedTutorEvaluation({
      cases: cases.slice(0, 1),
      fakeResponseOverrides: {
        "pres-01": () =>
          JSON.stringify({
            communicatedIdeas: [
              { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
              { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
            ],
            corrections: [
              {
                before: "I work as a backend developer since 2021",
                after: "I have worked as a backend developer since 2021",
                reason: "Usa presente perfecto.",
              },
              {
                before: "I maintain APIs",
                after: "I maintained APIs",
                reason: "Cambia tiempo innecesariamente.",
              },
            ],
            nextTurnTipCode: "mantener_estructura",
          }),
      },
    });
    assert.equal(partialGoodCorruptedRest.failedCases, 1);
    assert.ok(partialGoodCorruptedRest.cases[0]?.failures.some((f) => f.rule === "invalid_corrected_answer"));

    // Acepta diferencias solo de espacios/mayúsculas en la respuesta corregida completa
    const whitespaceVariant = await runSimulatedTutorEvaluation({
      cases: cases.slice(0, 1),
      fakeResponseOverrides: {
        "pres-01": () =>
          JSON.stringify({
            communicatedIdeas: [
              { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
              { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
            ],
            corrections: [
              {
                before: "I work as a backend developer since 2021",
                after: "I   have worked as a backend developer since 2021",
                reason: "Usa presente perfecto.",
              },
            ],
            nextTurnTipCode: "mantener_estructura",
          }),
      },
    });
    assert.equal(whitespaceVariant.passedCases, 1);
  });

  test("punto 6: compara reservedMicroUsd real del almacén contra el saldo del tope y libera con not_sent antes de llamar", async () => {
    const cases = loadTutorEvalCases().slice(0, 2);
    const transitions: Array<{ id: string; transition: Transition }> = [];
    let seq = 0;
    // El almacén cobra una tarifa real mayor a la estimada: cada reserva cuesta 12 000 microUSD y concilia 11 000.
    // Con tope 20 000 microUSD: el caso 1 cabe (12 000 <= 20 000, queda saldo 9 000);
    // el caso 2 reserva 12 000 > 9 000 -> lanza ProviderNotExecutedError("not_sent"), libera la reserva y 0 llamadas a Bedrock.
    const store: UsageStore = {
      async reserve() {
        seq += 1;
        return { outcome: "created", id: `res-real-${seq}`, state: "reserved", reserved_microusd: 12_000 };
      },
      async transition(id, transition) {
        transitions.push({ id, transition });
        return {
          outcome: "ok",
          state: transition.to,
          actual_microusd: transition.to === "reconciled" ? 11_000 : undefined,
        };
      },
      async registerGuestSession() {
        return { outcome: "created" };
      },
    };
    const usage = createUsageService({
      store,
      secret: "secreto-prueba-doubles-evaluacion-real-".padEnd(48, "x"),
      log: () => {},
    });

    let bedrockCalls = 0;
    const realDoubleProvider = {
      mode: "bedrock" as const,
      async invoke() {
        bedrockCalls += 1;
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
                reason: "Usa presente perfecto.",
              },
            ],
            nextTurnTipCode: "mantener_estructura",
          }),
          stopReason: "tool_use",
          units: { input_token: 400, output_token: 120 },
          latencyMs: 12,
        };
      },
    };

    const summary = await runRealTutorEvaluationWithDoublesForTests({
      cases,
      provider: realDoubleProvider,
      config: { region: "us-east-1", modelId: "us.amazon.nova-2-lite-v1:0" },
      usage,
      budget: {
        tariff: { inputMicroUsdPerMillion: 300_000, outputMicroUsdPerMillion: 2_500_000 },
        maxBudgetMicroUsd: 20_000,
      },
    });

    assert.equal(bedrockCalls, 1);
    assert.equal(summary.cases[0]?.passed, true);
    assert.equal(summary.cases[1]?.passed, false);
    assert.equal(summary.cases[1]?.attempts, 0);
    assert.equal(summary.reservedOrSpentMicroUsd, 11_000);
    assert.ok(summary.reservedOrSpentMicroUsd <= 20_000);
    assert.deepEqual(transitions[0], {
      id: "res-real-1",
      transition: { to: "reconciled", actualUnits: { input_token: 400, output_token: 120 } },
    });
    assert.deepEqual(transitions[1], {
      id: "res-real-2",
      transition: { to: "released", evidence: "not_sent" },
    });
  });

  test("comando CLI por defecto anuncia simulación, suma intentos en reintento y bloquea --real sin requisitos", async () => {
    const output = execFileSync(process.execPath, [scriptPath], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    assert.match(output, /SIMULACIÓN — PROVEEDOR FALSO/);
    assert.match(output, /Casos: 20\/20 aprobados/);
    assert.match(output, /Tabla ajuste — ideas buenas:/);
    assert.match(output, /Tabla reservada — ideas buenas:/);
    assert.match(output, /gramática aceptada:/);
    assert.match(output, /vocabulario sugerido: 15\/15 \(100%\)/);
    assert.match(output, /ideas: 0\/20, gramática: 0\/33, vocabulario: 0\/33/);
    assert.match(output, /tarifa SIN verificar/);

    assert.equal(checkRealEvaluationGuard({ CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({}, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: false }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, true);

    const estimate = estimateMaxEvaluationCost(loadTutorEvalCases());
    assert.equal(estimate.verified, false);
    assert.equal(estimate.casesCount, 20);
    assert.equal(estimate.maxCallsWithRetries, 40);

    const blockedNoVar = spawnSync(
      process.execPath,
      [scriptPath, "--real", "--input-usd-per-1m", "0.30", "--output-usd-per-1m", "2.50", "--max-usd", "1.00"],
      { cwd: process.cwd(), encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } },
    );
    assert.equal(blockedNoVar.status, 1);
    assert.match(blockedNoVar.stderr, /TUTOR_EVAL_ALLOW_REAL_BEDROCK=1/);

    const blockedOverBudget = spawnSync(
      process.execPath,
      [scriptPath, "--real", "--input-usd-per-1m", "0.30", "--output-usd-per-1m", "2.50", "--max-usd", "0.01", "--confirm-max-cost"],
      { cwd: process.cwd(), encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, [REAL_EVAL_ALLOW_ENV]: "1" } },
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

    const blockedNoTariff = spawnSync(process.execPath, [scriptPath, "--real", "--confirm-max-cost"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH, [REAL_EVAL_ALLOW_ENV]: "1" },
    });
    assert.equal(blockedNoTariff.status, 1);
    assert.match(blockedNoTariff.stderr, /tarifa|max-usd/i);

    // Suma tokens y latencia de todos los intentos (1 fallo JSON + 1 reintento)
    let attemptCount = 0;
    const retrySummary = await runSimulatedTutorEvaluation({
      cases: loadTutorEvalCases().slice(0, 1),
      fakeResponseOverrides: {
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
      },
    });
    assert.equal(retrySummary.passedCases, 1);
    assert.equal(retrySummary.retriesUsed, 1);
    assert.equal(retrySummary.latencyMs.total, 16);
    assert.ok(retrySummary.totalInputTokens > 300);
  });
});
