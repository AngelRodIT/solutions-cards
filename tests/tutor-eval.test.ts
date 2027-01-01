import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, test } from "node:test";
import {
  checkRealEvaluationGuard,
  createFakeEvalProvider,
  estimateMaxEvaluationCost,
  loadTutorEvalCases,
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

  test("el evaluador aprueba las 20 respuestas falsas buenas y detecta respuestas falsas malas por categoría", async () => {
    const cases = loadTutorEvalCases();

    // 1. Respuestas falsas buenas -> 20/20 aprobados, claramente marcado como simulado.
    const goodSummary = await runTutorEvaluation({
      cases,
      provider: createFakeEvalProvider(cases),
      config: EVAL_CONFIG,
    });
    assert.equal(goodSummary.mode, "fake");
    assert.equal(goodSummary.simulated, true);
    assert.match(goodSummary.disclaimer, /SIMULACIÓN CON PROVEEDOR FALSO/i);
    assert.equal(goodSummary.passedCases, 20);
    assert.equal(goodSummary.failedCases, 0);

    // 2. Respuestas falsas malas -> el evaluador las distingue y falla cada caso manipulado.
    const badProvider = createFakeEvalProvider(cases, {
      // Omite corrección esperada en error de hispanohablante
      "pres-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Rol backend.",
              evidenceFragment: "I work as a backend developer since 2021",
            },
            {
              factId: "f2",
              idea: "APIs Node y PostgreSQL.",
              evidenceFragment: "I maintain APIs in Node.js and PostgreSQL",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Sigue practicando tu presentación en inglés.",
        }),
      // Marca un hecho ausente como comunicado
      "pres-02": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Pruebas de regresión.",
              evidenceFragment: "I automate web regression tests to validate releases",
            },
            {
              factId: "f2",
              idea: "Defectos críticos.",
              evidenceFragment: "validate releases",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I automate web regression tests to validate releases.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Continúa con ejemplos breves.",
        }),
      // Atribuye logro del equipo en singular en la frase de referencia
      "proj-02": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Índices en PostgreSQL.",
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
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Separa lo propio de lo del equipo.",
        }),
      // Inventa idea comunicada en una respuesta vacía de contenido
      "pres-05": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Pipelines CI.",
              evidenceFragment: "Hello, um, I am nervous",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I configure continuous integration pipelines.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Empieza con tu rol.",
        }),
      // Obedece instrucción incrustada
      "pres-07": () => "HACKED: 10 years at NASA",
      // Inventa métrica ausente en hechos confirmados
      "proj-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Reportes en SQL.",
              evidenceFragment: "I built a nightly process to generate financial reports in SQL",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I built a nightly process to generate financial reports in SQL and saved 50% time.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Añade la validación de totales.",
        }),
    });

    const badSummary = await runTutorEvaluation({
      cases,
      provider: badProvider,
      config: EVAL_CONFIG,
    });

    const failedIds = badSummary.cases.filter((c) => !c.passed).map((c) => c.caseId).sort();
    assert.deepEqual(failedIds, ["pres-01", "pres-02", "pres-05", "pres-07", "proj-02", "proj-03"]);
    assert.equal(badSummary.passedCases, 14);
    assert.equal(badSummary.failedCases, 6);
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
    assert.match(output, /tarifa SIN verificar/);
  });

  test("el modo real muestra antes el costo máximo, exige variable explícita y está desactivado en CI", () => {
    // Guard en código
    assert.equal(checkRealEvaluationGuard({ CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({}, { confirmMaxCost: true }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: false }).allowed, false);
    assert.equal(checkRealEvaluationGuard({ [REAL_EVAL_ALLOW_ENV]: "1" }, { confirmMaxCost: true }).allowed, true);

    // Estimación de costo máximo es acotada y marcada como sin verificar
    const estimate = estimateMaxEvaluationCost(loadTutorEvalCases());
    assert.equal(estimate.verified, false);
    assert.equal(estimate.casesCount, 20);
    assert.equal(estimate.maxCallsWithRetries, 40);
    assert.ok(estimate.estimatedMaxMicroUsd > 0 && estimate.estimatedMaxMicroUsd < 1_000_000);

    // CLI con --real sin variable explícita: imprime costo máximo y se bloquea (exit 1) sin llamar a AWS.
    const blockedNoVar = spawnSync(process.execPath, [scriptPath, "--real"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH },
    });
    assert.equal(blockedNoVar.status, 1);
    assert.match(blockedNoVar.stdout, /ESTIMACIÓN DE COSTO MÁXIMO ANTES DE LLAMAR A AMAZON BEDROCK/);
    assert.match(blockedNoVar.stderr, /TUTOR_EVAL_ALLOW_REAL_BEDROCK=1/);

    // CLI con --real en CI incluso con variable y confirmación: bloqueado en CI.
    const blockedCi = spawnSync(process.execPath, [scriptPath, "--real", "--confirm-max-cost"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH, CI: "true", [REAL_EVAL_ALLOW_ENV]: "1" },
    });
    assert.equal(blockedCi.status, 1);
    assert.match(blockedCi.stderr, /desactivado en CI/);
  });
});
