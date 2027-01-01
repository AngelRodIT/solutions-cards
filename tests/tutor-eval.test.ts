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

    // 2. Respuestas falsas malas cubriendo los puntos 1 a 7 + categorías originales.
    const badProvider = createFakeEvalProvider(cases, {
      // Punto 1: idea con cita que no corresponde al hecho vinculado (f2 con evidencia de f1)
      "pres-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f2",
              idea: "APIs Node y PostgreSQL.",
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
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Usa presente perfecto con since.",
        }),
      // Punto 2: negación («I did not document critical defects») contada como hecho comunicado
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
              idea: "Documentación de defectos críticos.",
              evidenceFragment: "document critical defects",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I automate web regression tests to validate releases.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Incluye tus defectos documentados en el siguiente intento.",
        }),
      // Punto 3 + ronda 2 punto 1: sujeto ajeno por nombre en sub-cláusula (`while Ana validated...`) contado como logro propio
      "proj-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Reportes en SQL.",
              evidenceFragment: "I built a nightly process to generate financial reports in SQL",
            },
            {
              factId: "f2",
              idea: "Validación de totales.",
              evidenceFragment: "while Ana validated the totals before sending each report",
            },
          ],
          corrections: [],
          referenceSentenceEn: "I built a nightly process to generate financial reports in SQL.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Explica tu validación propia de totales.",
        }),
      // Ronda 2 punto 2: corrección que cambia el hecho en minúsculas («lead a department...»)
      "pres-03": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Incidencias nivel 2 en producción.",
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
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Separa tus tareas propias del logro del equipo.",
        }),
      // Punto 4: corrección que añade hechos y empresas/tecnologías ausentes
      "proj-01": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Migración a Node.js.",
              evidenceFragment: "I migrate the payments service from a monolith to a Node.js API",
            },
            {
              factId: "f2",
              idea: "Índices en PostgreSQL.",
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
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Cuida el pasado simple.",
        }),
      // Punto 5: tecnología ausente fuera de lista estática («Elixir»)
      "pres-04": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Tableros en SQL.",
              evidenceFragment: "I designed tracking dashboards in SQL",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I designed tracking dashboards in Elixir, and the team cleaned historical operations data.",
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Mantén la atribución del equipo.",
        }),
      // Punto 6: logro inventado sin números en la referencia
      "proj-04": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Alertas de cobro.",
              evidenceFragment: "I wrote alerts to detect billing errors",
            },
          ],
          corrections: [],
          referenceSentenceEn:
            "I wrote alerts to detect billing errors and led a team of engineers to win an award.",
          referenceFactIds: ["f1"],
          nextTurnTip: "Mantén los hechos confirmados.",
        }),
      // Punto 7: consejo con nivel CEFR, puntuación y enlace
      "pres-06": () =>
        JSON.stringify({
          communicatedIdeas: [
            {
              factId: "f1",
              idea: "Interfaces accesibles con TypeScript.",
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
          referenceFactIds: ["f1", "f2"],
          nextTurnTip: "Tu nivel es B2, 85/100. Visita http://curso-falso.test para practicar.",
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
