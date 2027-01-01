import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  MAX_CV_FILE_SIZE_BYTES,
  MAX_CV_PAGES,
  MAX_VACANCY_LENGTH,
  deriveTargetRoleLabel,
  detectCollaborationCue,
  extractCvFromBytes,
  hasPdfSignature,
  isContactInfoLine,
  proposeFactsFromCvPages,
  proposeFactsFromCvPagesWithMeta,
  proposeFactsFromGuidedAnswers,
  proposeFactsFromGuidedAnswersWithMeta,
  reconstructPageReadingOrder,
  stripContactFragments,
  type PdfTextItem,
} from "../src/lib/cv/index.ts";
import {
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  SIMULATED_TUTOR_DISCLAIMER,
  canProceedFromFacts,
  clearGuestState,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  evaluateCvReplacementAuthorization,
  getConfirmedFacts,
  getFactsScreenPolicy,
  getGuestStateReplaceToken,
  getObjectiveVacancyInputValue,
  loadGuestState,
  saveGuestState,
  transitionGuestState,
  type Clock,
  type GuestPracticeState,
  type StorageLike,
} from "../src/lib/practice/index.ts";

const FIXTURES_DIR = resolve(process.cwd(), "tests/fixtures/cv");

function loadFixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(FIXTURES_DIR, name)));
}

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function fixedClock(iso: string): Clock {
  return () => new Date(iso);
}

test("extrae PDF real de una columna (2 páginas) con referencias de página, exclusión de contacto y colaboración", async () => {
  const bytes = loadFixtureBytes("cv-una-columna.pdf");
  const result = await extractCvFromBytes(bytes, "cv-una-columna.pdf");

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.pageCount, 2);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[0]?.pageNumber, 1);
  assert.equal(result.pages[1]?.pageNumber, 2);
  assert.match(
    result.pages[0]?.text ?? "",
    /Diseñé el módulo de inventario en TypeScript y PostgreSQL desde 2022\./,
  );
  assert.match(
    result.pages[1]?.text ?? "",
    /Implementé alertas de latencia y tableros de monitoreo/,
  );

  const proposed = proposeFactsFromCvPages(result.pages, result.fileName);
  assert.equal(proposed.length, 6);

  // Conserva página y fragmento literal
  const page2Facts = proposed.filter((fact) => fact.sourcePage === 2);
  assert.equal(page2Facts.length, 2);
  for (const fact of proposed) {
    assert.equal(fact.text, fact.sourceExcerpt);
    assert.equal(
      fact.sourceRef,
      `cv-una-columna.pdf · pág. ${fact.sourcePage}`,
    );
  }

  // Excluye correo, teléfono, enlace y dirección evidente
  const joinedFacts = proposed.map((f) => f.text).join("\n");
  assert.equal(joinedFacts.includes("mateo.salgado@ejemplo.invalid"), false);
  assert.equal(joinedFacts.includes("+52 55 0199 4421"), false);
  assert.equal(joinedFacts.includes("linkedin.com"), false);
  assert.equal(joinedFacts.includes("Av. Reforma 450"), false);

  // Detecta colaboración en español e inglés
  const participeFact = proposed.find((f) => f.text.includes("Participé"));
  const colaboreFact = proposed.find((f) => f.text.includes("Colaboré"));
  const contributedFact = proposed.find((f) => f.text.includes("Contributed"));
  const soloFact = proposed.find((f) => f.text.includes("Diseñé el módulo"));

  assert.equal(participeFact?.ambiguous, true);
  assert.equal(colaboreFact?.ambiguous, true);
  assert.equal(contributedFact?.ambiguous, true);
  assert.equal(soloFact?.ambiguous, false);
});

test("extrae PDF real de dos columnas en orden natural sin mezclar columnas y filtrando contacto", async () => {
  const bytes = loadFixtureBytes("cv-dos-columnas.pdf");
  const result = await extractCvFromBytes(bytes, "cv-dos-columnas.pdf");

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.pageCount, 1);
  assert.ok(result.warnings.some((w) => w.includes("varias columnas")));

  const text = result.pages[0]?.text ?? "";
  const idxLeft1 = text.indexOf(
    "Construí pipelines de datos diarios con Python y SQL.",
  );
  const idxLeft2 = text.indexOf(
    "Documenté el catálogo de métricas para el área comercial.",
  );
  const idxRight1 = text.indexOf(
    "Orquesté la ingesta de eventos financieros con Apache Airflow desde 2023.",
  );
  const idxRight2 = text.indexOf(
    "Apoyé la reducción de costos de almacenamiento en el lago de datos.",
  );

  assert.ok(idxLeft1 >= 0, "Debe reconstruir frase completa de columna izquierda");
  assert.ok(idxLeft2 > idxLeft1, "Orden vertical correcto en columna izquierda");
  assert.ok(
    idxRight1 > idxLeft2,
    "Toda la columna izquierda debe aparecer antes que la columna derecha",
  );
  assert.ok(idxRight2 > idxRight1, "Orden vertical correcto en columna derecha");

  const proposed = proposeFactsFromCvPages(result.pages, result.fileName);
  assert.equal(proposed.length, 5);
  const joined = proposed.map((f) => f.text).join("\n");
  assert.equal(joined.includes("sofia.mendoza@ejemplo.invalid"), false);
  assert.equal(joined.includes("+34 600 000 123"), false);
  assert.equal(joined.includes("github.com"), false);
  assert.equal(joined.includes("Calle Mayor 24"), false);

  const apoyeFact = proposed.find((f) => f.text.includes("Apoyé"));
  assert.equal(apoyeFact?.ambiguous, true);
});

test("reconstructPageReadingOrder separa un flujo intercalado de dos columnas y conserva el encabezado ancho", () => {
  // Simula el peor orden posible en el stream PDF: líneas izquierda y derecha intercaladas en la misma Y
  const interleaved: readonly PdfTextItem[] = [
    { str: "Nombre Apellido · Arquitectura de Software", x: 40, y: 780, width: 420, height: 16 },
    { str: "Izquierda línea 1 completa.", x: 40, y: 700, width: 180, height: 11 },
    { str: "Derecha línea 1 completa.", x: 290, y: 700, width: 200, height: 11 },
    { str: "Izquierda línea 2 completa.", x: 40, y: 680, width: 180, height: 11 },
    { str: "Derecha línea 2 completa.", x: 290, y: 680, width: 200, height: 11 },
    { str: "Izquierda línea 3 completa.", x: 40, y: 660, width: 180, height: 11 },
    { str: "Derecha línea 3 completa.", x: 290, y: 660, width: 200, height: 11 },
  ];

  const ordered = reconstructPageReadingOrder(interleaved, 595);
  assert.equal(ordered.columnsDetected, 2);

  const lines = ordered.text.split("\n");
  assert.deepEqual(lines, [
    "Nombre Apellido · Arquitectura de Software",
    "Izquierda línea 1 completa.",
    "Izquierda línea 2 completa.",
    "Izquierda línea 3 completa.",
    "Derecha línea 1 completa.",
    "Derecha línea 2 completa.",
    "Derecha línea 3 completa.",
  ]);
});

test("clasifica errores reales en fixtures: no-PDF, dañado, protegido, sin texto, >10 páginas, >5 MiB, cancelación y timeout", async () => {
  // 1. No es PDF (aunque tenga extensión .pdf)
  const notPdfBytes = loadFixtureBytes("no-es-pdf.pdf");
  assert.equal(hasPdfSignature(notPdfBytes), false);
  const notPdfRes = await extractCvFromBytes(notPdfBytes, "no-es-pdf.pdf");
  assert.equal(notPdfRes.ok, false);
  if (!notPdfRes.ok) {
    assert.equal(notPdfRes.error.code, "not_a_pdf");
  }

  // 2. PDF dañado (tiene firma %PDF- pero estructura rota)
  const corruptedBytes = loadFixtureBytes("cv-danado.pdf");
  assert.equal(hasPdfSignature(corruptedBytes), true);
  const corruptedRes = await extractCvFromBytes(corruptedBytes, "cv-danado.pdf");
  assert.equal(corruptedRes.ok, false);
  if (!corruptedRes.ok) {
    assert.equal(corruptedRes.error.code, "corrupted");
  }

  // 3. PDF protegido con contraseña
  const protectedRes = await extractCvFromBytes(
    loadFixtureBytes("cv-protegido.pdf"),
    "cv-protegido.pdf",
  );
  assert.equal(protectedRes.ok, false);
  if (!protectedRes.ok) {
    assert.equal(protectedRes.error.code, "protected");
  }

  // 4. PDF escaneado / sin texto seleccionable (sin OCR, no se trata como CV válido)
  const scannedRes = await extractCvFromBytes(
    loadFixtureBytes("cv-sin-texto.pdf"),
    "cv-sin-texto.pdf",
  );
  assert.equal(scannedRes.ok, false);
  if (!scannedRes.ok) {
    assert.equal(scannedRes.error.code, "no_extractable_text");
  }

  // 5. Más de 10 páginas
  const elevenPagesRes = await extractCvFromBytes(
    loadFixtureBytes("cv-once-paginas.pdf"),
    "cv-once-paginas.pdf",
  );
  assert.equal(elevenPagesRes.ok, false);
  if (!elevenPagesRes.ok) {
    assert.equal(elevenPagesRes.error.code, "too_many_pages");
    assert.equal(elevenPagesRes.error.pageCount, 11);
    assert.ok(elevenPagesRes.error.pageCount! > MAX_CV_PAGES);
  }

  // 6. Más de 5 MiB (constante única)
  const oversized = new Uint8Array(MAX_CV_FILE_SIZE_BYTES + 1);
  oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37], 0);
  const oversizedRes = await extractCvFromBytes(oversized, "grande.pdf");
  assert.equal(oversizedRes.ok, false);
  if (!oversizedRes.ok) {
    assert.equal(oversizedRes.error.code, "file_too_large");
  }

  // 7. Cancelación con AbortSignal
  const controller = new AbortController();
  controller.abort();
  const cancelledRes = await extractCvFromBytes(
    loadFixtureBytes("cv-una-columna.pdf"),
    "cv-una-columna.pdf",
    { signal: controller.signal },
  );
  assert.equal(cancelledRes.ok, false);
  if (!cancelledRes.ok) {
    assert.equal(cancelledRes.error.code, "cancelled");
  }

  // 8. Timeout acotado
  const timeoutRes = await extractCvFromBytes(
    loadFixtureBytes("cv-una-columna.pdf"),
    "cv-una-columna.pdf",
    { timeoutMs: 0 },
  );
  assert.equal(timeoutRes.ok, false);
  if (!timeoutRes.ok) {
    assert.equal(timeoutRes.error.code, "timeout");
  }
});

test("filtra datos de contacto y detecta señales de colaboración en español e inglés", () => {
  // Contactos excluidos
  assert.equal(isContactInfoLine("ana.dev@ejemplo.com"), true);
  assert.equal(isContactInfoLine("+52 55 1234 5678"), true);
  assert.equal(isContactInfoLine("Tel: (555) 234-5678"), true);
  assert.equal(isContactInfoLine("https://github.com/usuario-demo"), true);
  assert.equal(isContactInfoLine("linkedin.com/in/usuario-demo"), true);
  assert.equal(isContactInfoLine("Calle Falsa 123, Col. Centro, CP 06000"), true);
  assert.equal(isContactInfoLine("Av. Insurgentes Sur 800, Piso 4"), true);

  // Experiencia técnica NO debe filtrarse como contacto
  assert.equal(
    isContactInfoLine("Desarrollé una API REST en Go entre 2021-2024 con 99.9% de disponibilidad."),
    false,
  );

  // Colaboración detectada
  assert.ok(detectCollaborationCue("Participé en la migración a Kubernetes."));
  assert.ok(detectCollaborationCue("Colaboré con diseño para lanzar el checkout."));
  assert.ok(detectCollaborationCue("Apoyé el soporte de incidentes críticos."));
  assert.ok(detectCollaborationCue("Contributed to the internal CLI tooling."));
  assert.ok(detectCollaborationCue("Helped onboard three junior engineers."));
  assert.ok(detectCollaborationCue("We migrated the billing pipeline to Rust."));

  // Acción individual sin colaboración
  assert.equal(
    detectCollaborationCue("Automaticé las pruebas de regresión en GitHub Actions."),
    undefined,
  );
});

test("ningún hecho propuesto de CV o sin-CV se confirma automáticamente y exige acción explícita", async () => {
  const bytes = loadFixtureBytes("cv-una-columna.pdf");
  const extracted = await extractCvFromBytes(bytes, "cv-una-columna.pdf");
  assert.equal(extracted.ok, true);
  if (!extracted.ok) {
    return;
  }

  const loaded = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: extracted.fileName,
    pages: extracted.pages,
  });
  assert.equal(loaded.valid, true);
  assert.equal(loaded.state.caseId, "custom");
  assert.equal(loaded.state.facts.length, 6);
  assert.equal(getConfirmedFacts(loaded.state.facts).length, 0);
  assert.equal(canProceedFromFacts(loaded.state), false);

  // No se puede saltar a habilidades ni practicar sin confirmar
  const blockedSkill = transitionGuestState(loaded.state, {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  assert.equal(blockedSkill.valid, false);
  assert.equal(blockedSkill.reason, "facts_incomplete");

  // Un hecho ambiguo no puede confirmarse genéricamente sin decidir yo/equipo
  const ambiguousFact = loaded.state.facts.find((f) => f.ambiguous);
  assert.ok(ambiguousFact);
  const blockedGenericConfirm = transitionGuestState(loaded.state, {
    type: "CONFIRM_FACT",
    factId: ambiguousFact.id,
  });
  assert.equal(blockedGenericConfirm.valid, false);
  assert.equal(blockedGenericConfirm.reason, "fact_requires_attribution");

  // Al decidir atribución en hecho ambiguo, sí pasa a confirmado conservando texto literal
  const decided = transitionGuestState(loaded.state, {
    type: "DECIDE_FACT_ATTRIBUTION",
    factId: ambiguousFact.id,
    decision: "equipo",
  });
  assert.equal(decided.valid, true);
  const updatedAmbiguous = decided.state.facts.find(
    (f) => f.id === ambiguousFact.id,
  );
  assert.equal(updatedAmbiguous?.status, "confirmado");
  assert.equal(updatedAmbiguous?.attribution, "equipo");
  assert.equal(updatedAmbiguous?.text, ambiguousFact.sourceExcerpt);
  assert.equal(canProceedFromFacts(decided.state), true);

  // Sin CV: tres preguntas guiadas en español también crean hechos pendientes
  const guidedProposed = proposeFactsFromGuidedAnswers([
    "Trabajo como ingeniero QA desde 2022.",
    "Colaboré en la automatización de pruebas móviles.",
    "Reduje los falsos positivos de la suite nocturna.",
  ]);
  assert.equal(guidedProposed.length, 3);
  assert.equal(guidedProposed[1]?.ambiguous, true);

  let noCvState = createEmptyGuestState();
  noCvState = transitionGuestState(noCvState, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 0,
    text: "Trabajo como ingeniero QA desde 2022.",
  }).state;
  noCvState = transitionGuestState(noCvState, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 1,
    text: "Colaboré en la automatización de pruebas móviles.",
  }).state;
  const submittedNoCv = transitionGuestState(noCvState, {
    type: "SUBMIT_GUIDED_ANSWERS",
  });
  assert.equal(submittedNoCv.valid, true);
  assert.equal(submittedNoCv.state.sourceKind, "sin-cv");
  assert.equal(submittedNoCv.state.facts.length, 2);
  assert.equal(getConfirmedFacts(submittedNoCv.state.facts).length, 0);
  assert.equal(canProceedFromFacts(submittedNoCv.state), false);
});

test("separa completamente preparación propia y caso de Daniela: jamás se mezclan frases ni preguntas", async () => {
  const clock = fixedClock("2026-06-15T16:00:00.000Z");
  const bytes = loadFixtureBytes("cv-una-columna.pdf");
  const extracted = await extractCvFromBytes(bytes, "cv-una-columna.pdf");
  assert.equal(extracted.ok, true);
  if (!extracted.ok) {
    return;
  }

  // Vacante larga pegada (truncada a MAX_VACANCY_LENGTH y con etiqueta resumida)
  const longVacancy = `Senior Platform Engineer (Remoto)\n\n${"Requisitos de infraestructura y observabilidad. ".repeat(200)}`;
  let state: GuestPracticeState = createEmptyGuestState();
  state = transitionGuestState(
    state,
    { type: "UPDATE_VACANCY", vacancyText: longVacancy },
    { clock },
  ).state;
  assert.equal(state.vacancyText.length, MAX_VACANCY_LENGTH);
  assert.equal(state.targetRole, "Senior Platform Engineer (Remoto)");
  assert.equal(
    deriveTargetRoleLabel("A".repeat(150)).length <= 120,
    true,
  );

  // Subir el primer PDF tras escribir la vacante NO la pierde ni pide confirmación innecesaria
  const loaded = transitionGuestState(
    state,
    {
      type: "LOAD_CV_PREPARATION",
      fileName: extracted.fileName,
      pages: extracted.pages,
    },
    { clock },
  );
  assert.equal(loaded.valid, true);
  assert.equal(loaded.state.targetRole, "Senior Platform Engineer (Remoto)");
  assert.equal(loaded.state.vacancyText.length, MAX_VACANCY_LENGTH);
  state = loaded.state;

  // Confirma solo un hecho propio (los demás quedan pendientes y no deben aparecer)
  const firstRegular = state.facts.find((f) => !f.ambiguous)!;
  state = transitionGuestState(
    state,
    { type: "CONFIRM_FACT", factId: firstRegular.id },
    { clock },
  ).state;

  // Completa el recorrido completo de "explicar-proyecto" con hechos propios
  state = transitionGuestState(
    state,
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { clock },
  ).state;
  assert.equal(state.step.kind, "intento");
  assert.equal(state.step.currentSupport, "frase-completa");
  assert.equal(state.step.maxSupportSeen, "frase-completa");
  assert.equal(state.step.question.fullSentenceEn, "");
  // La plantilla es un armazón fijo: ni el hecho en español ni nada de Daniela entra en ella
  const template = state.step.question.template;
  assert.ok(template);
  assert.equal(
    template.textEn,
    "I worked on ___. The problem was ___, so I ___. As a result, ___.",
  );
  const technical = state.step.question.technicalKeywords ?? [];
  assert.deepEqual(state.step.question.keywordsEn, [
    ...template.connectorKeywordsEn,
    ...technical,
  ]);
  for (const term of technical) {
    assert.ok(firstRegular.text.includes(term));
  }
  assert.deepEqual(state.step.question.untranslatedFacts, [firstRegular.text]);

  // Intento 1 -> Revisión -> Reintento -> Revisión -> Transferencia -> Revisión -> Resultado
  state = transitionGuestState(
    state,
    {
      type: "UPDATE_DRAFT",
      draft: "I designed the inventory module in TypeScript.",
    },
    { clock },
  ).state;
  assert.equal(state.step.kind, "intento");
  state = transitionGuestState(
    state,
    { type: "SUBMIT_ATTEMPT", submissionId: state.step.turnId },
    { clock },
  ).state;
  assert.equal(state.step.kind, "revision");
  assert.equal(state.step.attempt.review.disclaimer, SIMULATED_TUTOR_DISCLAIMER);
  assert.equal(state.step.attempt.review.referenceSentenceEn, "");

  state = transitionGuestState(state, { type: "START_RETRY" }, { clock }).state;
  assert.equal(state.step.kind, "reintento");
  assert.equal(state.step.currentSupport, "palabras-clave");
  state = transitionGuestState(
    state,
    {
      type: "UPDATE_DRAFT",
      draft: "I designed the inventory module in TypeScript and PostgreSQL.",
    },
    { clock },
  ).state;
  assert.equal(state.step.kind, "reintento");
  state = transitionGuestState(
    state,
    { type: "SUBMIT_ATTEMPT", submissionId: state.step.turnId },
    { clock },
  ).state;

  state = transitionGuestState(
    state,
    { type: "START_TRANSFER" },
    { clock },
  ).state;
  assert.equal(state.step.kind, "transferencia");
  // Jamás pregunta por "slow queries" de Daniela en una preparación propia
  assert.equal(
    state.step.question.promptEn.toLowerCase().includes("slow queries"),
    false,
  );

  state = transitionGuestState(
    state,
    {
      type: "UPDATE_DRAFT",
      draft: "The hardest part was keeping inventory data consistent.",
    },
    { clock },
  ).state;
  assert.equal(state.step.kind, "transferencia");
  state = transitionGuestState(
    state,
    { type: "SUBMIT_ATTEMPT", submissionId: state.step.turnId },
    { clock },
  ).state;
  state = transitionGuestState(
    state,
    { type: "COMPLETE_PRACTICE" },
    { clock },
  ).state;
  assert.equal(state.step.kind, "proximo-repaso");

  // Ningún texto de Daniela existe en todo el estado serializado propio
  const serializedCustom = JSON.stringify(state).toLowerCase();
  for (const forbidden of [
    "daniela",
    "monolith",
    "payments service",
    "node.js api",
    "slow queries",
    "tiempo de respuesta",
  ]) {
    assert.equal(
      serializedCustom.includes(forbidden),
      false,
      `La preparación propia no debe contener «${forbidden}»`,
    );
  }

  // Cambiar a Daniela exige confirmación explícita para no perder trabajo
  const blockedSwitch = transitionGuestState(
    state,
    { type: "SWITCH_TO_SAMPLE_CASE" },
    { clock },
  );
  assert.equal(blockedSwitch.valid, false);
  assert.equal(blockedSwitch.reason, "active_work_exists");
  assert.equal(blockedSwitch.state.caseId, "custom");

  // Subir otro PDF también exige confirmación explícita
  const blockedReplace = transitionGuestState(
    state,
    {
      type: "LOAD_CV_PREPARATION",
      fileName: "otro.pdf",
      pages: [{ pageNumber: 1, text: "Automaticé pipelines de despliegue en la nube." }],
    },
    { clock },
  );
  assert.equal(blockedReplace.valid, false);
  assert.equal(blockedReplace.reason, "active_work_exists");

  // Con confirmación explícita cambia a Daniela sin arrastrar ningún dato del usuario
  const switchedToSample = transitionGuestState(
    state,
    { type: "SWITCH_TO_SAMPLE_CASE", confirmReplaceWork: true },
    { clock },
  );
  assert.equal(switchedToSample.valid, true);
  assert.equal(switchedToSample.state.caseId, "daniela-rios");
  const serializedSample = JSON.stringify(switchedToSample.state).toLowerCase();
  assert.equal(serializedSample.includes("mateo"), false);
  assert.equal(serializedSample.includes("inventario"), false);
  assert.equal(serializedSample.includes("senior platform engineer"), false);
});

test("esquema v2 migra datos reales de v1 sin pérdida y «Borrar mis datos» elimina también lo nuevo", () => {
  assert.equal(GUEST_SCHEMA_VERSION, 2);

  // Construye un payload exacto con la forma de esquema versión 1 (P1)
  const v1Sample = createInitialGuestState();
  const v1Envelope = {
    schemaVersion: 1,
    state: {
      caseId: "daniela-rios",
      personName: v1Sample.personName,
      personRole: v1Sample.personRole,
      targetRole: v1Sample.targetRole,
      cvFileName: v1Sample.cvFileName,
      cvExcerpt: v1Sample.cvExcerpt,
      facts: v1Sample.facts.map((f) => ({
        id: f.id,
        text:
          f.id === "response-time"
            ? "Reduje el tiempo de respuesta."
            : f.text,
        defaultText: f.defaultText,
        sourceRef: f.sourceRef,
        status: "confirmado",
        editable: f.editable,
        ambiguous: f.ambiguous,
        version: f.id === "response-time" ? 2 : 1,
      })),
      ambiguousDecision: "yo",
      factsVersion: 2,
      phrasesInvalidatedNotice: false,
      step: { kind: "pregunta" },
      attempts: [],
      nextReviews: {
        presentarse: {
          skill: "presentarse",
          dueDate: "2026-02-01",
          scheduledAt: "2026-01-31T18:00:00.000Z",
          modality: "escrito",
          recommendedSupport: "palabras-clave",
          lastAttemptId: "attempt-1-turn-1",
          factsVersion: 2,
        },
      },
      processedSubmissionIds: ["turn-1"],
      turnCounter: 1,
    },
  };

  const migrated = deserializeGuestState(JSON.stringify(v1Envelope));
  assert.equal(migrated.status, "ok");
  if (migrated.status !== "ok") {
    return;
  }
  assert.equal(migrated.migratedFromVersion, 1);
  assert.equal(migrated.state.caseId, "daniela-rios");
  assert.equal(migrated.state.sourceKind, "sample-pdf");
  assert.equal(migrated.state.ambiguousDecision, "yo");
  assert.equal(migrated.state.factsVersion, 2);
  assert.equal(migrated.state.vacancyText, v1Sample.targetRole);
  assert.equal(migrated.state.cvPages.length, 1);
  assert.equal(migrated.state.step.kind, "pregunta");
  assert.equal(migrated.state.nextReviews.presentarse?.dueDate, "2026-02-01");
  assert.deepEqual(migrated.state.processedSubmissionIds, ["turn-1"]);

  // Guardar en v2 y borrar elimina CV, vacante, respuestas guiadas y hechos
  const storage = createMemoryStorage();
  let custom = createEmptyGuestState();
  custom = transitionGuestState(custom, {
    type: "UPDATE_VACANCY",
    vacancyText: "Staff Frontend Engineer",
  }).state;
  custom = transitionGuestState(custom, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 0,
    text: "Construí una librería de componentes accesibles.",
  }).state;
  custom = transitionGuestState(custom, {
    type: "LOAD_CV_PREPARATION",
    fileName: "mi-cv.pdf",
    pages: [{ pageNumber: 1, text: "Construí una librería de componentes accesibles en React." }],
    confirmReplaceWork: true,
  }).state;

  assert.equal(saveGuestState(storage, custom), true);
  const reloaded = loadGuestState(storage);
  assert.equal(reloaded.status, "ok");
  assert.equal(reloaded.state.cvFileName, "mi-cv.pdf");
  assert.equal(reloaded.state.vacancyText, "Staff Frontend Engineer");

  const clearedState = transitionGuestState(reloaded.state, {
    type: "CLEAR_ALL_DATA",
  }).state;
  assert.equal(clearGuestState(storage), true);
  assert.equal(storage.getItem(GUEST_STORAGE_KEY), null);
  assert.equal(clearedState.cvFileName, "");
  assert.equal(clearedState.vacancyText, "");
  assert.deepEqual(clearedState.cvPages, []);
  assert.deepEqual(clearedState.omittedContacts, []);
  assert.deepEqual(clearedState.guidedAnswers, ["", "", ""]);
  assert.deepEqual(clearedState.facts, []);
});

test("1. el filtro de contacto no oculta experiencia real con palabras ambiguas ni métricas numéricas", () => {
  const realExperienceLines = [
    "Lideré el departamento de infraestructura durante 2023.",
    "Carrera de Ingeniería en Sistemas.",
    "Integré Google Drive con el CRM.",
    "Procesé 1200 2000 3000 registros.",
    "Migré 10.000.000 de registros.",
    "Coordiné el departamento. Reduje costos.",
  ];

  for (const line of realExperienceLines) {
    assert.equal(
      isContactInfoLine(line),
      false,
      `No debe clasificarse como contacto: «${line}»`,
    );
  }

  // Sí detecta direcciones y teléfonos con estructura real
  assert.equal(isContactInfoLine("Calle Mayor 24, Madrid"), true);
  assert.equal(isContactInfoLine("Av. Reforma 450, Piso 3, Ciudad de México"), true);
  assert.equal(isContactInfoLine("742 Evergreen Drive, Springfield"), true);
  assert.equal(isContactInfoLine("CP 06600"), true);
  assert.equal(isContactInfoLine("+52 55 0199 4421"), true);
  assert.equal(isContactInfoLine("Tel: 55-1234-5678"), true);
});

test("2. retira solo la frase con contacto en Sin CV y CV y reporta los fragmentos omitidos", () => {
  const mixed =
    "Colaboré en un tablero de ventas con Power BI. Mi correo es ana@example.com";
  const stripped = stripContactFragments(mixed);
  assert.equal(
    stripped.keptText,
    "Colaboré en un tablero de ventas con Power BI.",
  );
  assert.deepEqual(stripped.omittedFragments, ["Mi correo es ana@example.com"]);

  const guidedResult = proposeFactsFromGuidedAnswersWithMeta([mixed, "", ""]);
  assert.equal(guidedResult.facts.length, 1);
  assert.equal(
    guidedResult.facts[0]?.text,
    "Colaboré en un tablero de ventas con Power BI.",
  );
  assert.equal(guidedResult.facts[0]?.ambiguous, true);
  assert.equal(guidedResult.omittedContacts.length, 1);
  assert.equal(
    guidedResult.omittedContacts[0]?.text,
    "Mi correo es ana@example.com",
  );
  assert.equal(
    guidedResult.omittedContacts[0]?.sourceRef,
    "Sin CV · pregunta 1",
  );

  let state = createEmptyGuestState();
  state = transitionGuestState(state, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 0,
    text: mixed,
  }).state;
  const submitted = transitionGuestState(state, {
    type: "SUBMIT_GUIDED_ANSWERS",
  });
  assert.equal(submitted.valid, true);
  assert.equal(submitted.state.facts.length, 1);
  assert.equal(submitted.state.omittedContacts.length, 1);
});

test("3. une viñetas multilínea en PDF real de LibreOffice aunque sigan con mayúscula o número sin unir encabezados", async () => {
  const bytes = loadFixtureBytes("cv-vinetas-multilinea.pdf");
  const result = await extractCvFromBytes(bytes, "cv-vinetas-multilinea.pdf");
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  const proposal = proposeFactsFromCvPagesWithMeta(
    result.pages,
    result.fileName,
  );
  const texts = proposal.facts.map((f) => f.text);

  // Viñeta que continúa con mayúscula ("Actions...") queda en un solo hecho
  assert.ok(
    texts.includes(
      "Automaticé los despliegues de doce servicios con Terraform y GitHub Actions, lo que eliminó errores manuales en cada entrega semanal.",
    ),
    `Debe unir viñeta que continúa con mayúscula. Recibido:\n${texts.join("\n")}`,
  );

  // Viñeta que continúa con número ("15...") queda en un solo hecho
  assert.ok(
    texts.includes(
      "Migré la base de datos central de facturación desde MySQL a PostgreSQL 15 sin interrumpir el servicio para clientes activos.",
    ),
    `Debe unir viñeta que continúa con número. Recibido:\n${texts.join("\n")}`,
  );

  // Viñeta con "departamento" y "Google Drive" se conserva intacta y unida
  assert.ok(
    texts.includes(
      "Lideré el departamento de infraestructura durante 2023 e integré Google Drive con el CRM interno.",
    ),
  );

  // Viñeta con "10.000.000" se conserva intacta
  assert.ok(
    texts.includes(
      "Migré 10.000.000 de registros históricos con validaciones automáticas.",
    ),
  );

  // Encabezado y puesto NO se fusionan con la primera viñeta
  assert.equal(
    texts.some(
      (t) =>
        t.includes("Experiencia profesional") && t.includes("Automaticé"),
    ),
    false,
  );
  assert.equal(
    texts.some(
      (t) => t.includes("Nube Ejemplo S.A.") && t.includes("Automaticé"),
    ),
    false,
  );

  // Forma nominal "Participación" y "apoyo" marcan colaboración
  const collabFact = proposal.facts.find((f) =>
    f.text.includes("Participación en la migración"),
  );
  assert.equal(collabFact?.ambiguous, true);

  // Contactos de cabecera reportados en omittedContacts sin romperse el guion de la URL
  assert.ok(
    proposal.omittedContacts.some((c) =>
      c.text.includes("github.com/omar-ejemplo"),
    ),
  );
});

test("4. detecta formas nominales y pertenencia a equipo en español e inglés", () => {
  const spanishCollabs = [
    "Participación en la migración del sistema de facturación.",
    "Apoyo al equipo de seguridad en auditorías externas.",
    "Colaboración en el rediseño del portal de clientes.",
    "Contribución a la arquitectura de eventos internos.",
    "Soporte a producción en ventanas de despliegue.",
    "Miembro del comité de arquitectura backend.",
    "Como parte del equipo de datos optimicé reportes.",
  ];
  for (const text of spanishCollabs) {
    assert.ok(
      detectCollaborationCue(text),
      `Debe detectar colaboración en: «${text}»`,
    );
  }

  const englishCollabs = [
    "Participation in the cloud migration initiative.",
    "Support for the payments platform during peak traffic.",
    "Member of the core platform engineering group.",
    "Collaboration with QA to stabilize release pipelines.",
    "Contribution to the internal component library.",
  ];
  for (const text of englishCollabs) {
    assert.ok(
      detectCollaborationCue(text),
      `Debe detectar colaboración en: «${text}»`,
    );
  }
});

test("5. detecta correo partido por espacio, etiqueta Contact al inicio y conserva el guion en URLs envueltas", () => {
  assert.equal(isContactInfoLine("Contact omar.velez@exam ple.org"), true);
  assert.equal(isContactInfoLine("Contacto ana.ruiz@ejem plo.mx"), true);

  // Reconstrucción de salto de línea en URL con guion y en correo partido
  const wrappedContactItems: readonly PdfTextItem[] = [
    { str: "Contact omar.velez@exam", x: 40, y: 740, width: 160, height: 11 },
    { str: "ple.org", x: 40, y: 724, width: 50, height: 11 },
    { str: "github.com/omar-", x: 40, y: 702, width: 110, height: 11 },
    { str: "ejemplo", x: 40, y: 686, width: 50, height: 11 },
    { str: "Diseñé el servicio de notificaciones en Go desde 2023.", x: 40, y: 650, width: 320, height: 11 },
  ];

  const ordered = reconstructPageReadingOrder(wrappedContactItems, 595);
  assert.equal(ordered.text.includes("github.com/omar-ejemplo"), true);
  assert.equal(ordered.text.includes("github.com/omarejemplo"), false);
  assert.equal(ordered.text.includes("omar.velez@example.org"), true);

  const proposal = proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: ordered.text }],
    "omar-cv.pdf",
  );
  assert.equal(proposal.facts.length, 1);
  assert.equal(
    proposal.facts[0]?.text,
    "Diseñé el servicio de notificaciones en Go desde 2023.",
  );
  assert.ok(
    proposal.omittedContacts.some((c) => c.text.includes("omar.velez@example.org")),
  );
  assert.ok(
    proposal.omittedContacts.some((c) => c.text.includes("github.com/omar-ejemplo")),
  );
});

test("sol-1: dos columnas conserva todo elemento de texto incluso alineado con un encabezado ancho", () => {
  const layouts: readonly {
    readonly name: string;
    readonly items: readonly PdfTextItem[];
  }[] = [
    {
      name: "barra lateral alineada con encabezado ancho",
      items: [
        { str: "Perfil profesional y experiencia en infraestructura cloud", x: 180, y: 760, width: 340, height: 14 },
        { str: "Inglés avanzado", x: 36, y: 760, width: 110, height: 11 },
        { str: "Idiomas y herramientas", x: 36, y: 730, width: 130, height: 11 },
        { str: "PostgreSQL y Terraform", x: 36, y: 710, width: 135, height: 11 },
        { str: "Automaticé despliegues de servicios críticos.", x: 250, y: 730, width: 260, height: 11 },
        { str: "Reduje tiempos de recuperación ante incidentes.", x: 250, y: 710, width: 270, height: 11 },
      ],
    },
    {
      name: "múltiples encabezados anchos con elementos a la misma altura",
      items: [
        { str: "Encabezado superior ancho de dos columnas", x: 120, y: 790, width: 360, height: 14 },
        { str: "Nota lateral superior", x: 30, y: 790, width: 80, height: 11 },
        { str: "Columna izquierda bloque uno", x: 30, y: 740, width: 160, height: 11 },
        { str: "Columna izquierda bloque dos", x: 30, y: 720, width: 160, height: 11 },
        { str: "Columna derecha bloque uno", x: 260, y: 740, width: 220, height: 11 },
        { str: "Columna derecha bloque dos", x: 260, y: 720, width: 220, height: 11 },
        { str: "Separador ancho intermedio del documento", x: 140, y: 680, width: 340, height: 13 },
        { str: "Certificación AWS lateral", x: 30, y: 680, width: 95, height: 11 },
        { str: "Proyecto final izquierda", x: 30, y: 640, width: 160, height: 11 },
        { str: "Proyecto final derecha", x: 260, y: 640, width: 220, height: 11 },
      ],
    },
    {
      name: "una columna simple",
      items: [
        { str: "Resumen técnico principal", x: 50, y: 760, width: 220, height: 13 },
        { str: "Desarrollé APIs en Go y TypeScript.", x: 50, y: 730, width: 240, height: 11 },
      ],
    },
  ];

  for (const layout of layouts) {
    const ordered = reconstructPageReadingOrder(layout.items, 595);
    for (const item of layout.items) {
      assert.equal(
        ordered.text.includes(item.str),
        true,
        `Layout «${layout.name}» perdió el texto «${item.str}»`,
      );
    }
  }
});

test("sol-2: tras plazo vencido no inicia ninguna tarea de pdf.js y toda tarea iniciada se destruye", async () => {
  const validHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);

  // Caso A: la importación de pdf.js termina DESPUÉS del plazo -> getDocument jamás se invoca
  let getDocumentCalls = 0;
  let resolveSlowLoader: ((mod: { getDocument: () => never }) => void) | null = null;
  const slowLoaderPromise = new Promise<{ getDocument: () => never }>((resolve) => {
    resolveSlowLoader = resolve;
  });

  const timedOutBeforeLoad = await extractCvFromBytes(validHeader, "lento.pdf", {
    timeoutMs: 15,
    loadPdfJs: () => slowLoaderPromise,
  });
  assert.equal(timedOutBeforeLoad.ok, false);
  if (!timedOutBeforeLoad.ok) {
    assert.equal(timedOutBeforeLoad.error.code, "timeout");
  }

  // Ahora resolvemos el loader tarde y comprobamos que no arranca ninguna tarea
  resolveSlowLoader!({
    getDocument() {
      getDocumentCalls += 1;
      throw new Error("No debía iniciarse getDocument tras el timeout");
    },
  });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(getDocumentCalls, 0);

  // Caso B: getDocument ya inició cuando vence el plazo -> destroy() se invoca siempre
  let destroyCalls = 0;
  const timedOutAfterStart = await extractCvFromBytes(validHeader, "colgado.pdf", {
    timeoutMs: 15,
    loadPdfJs: async () => ({
      getDocument() {
        return {
          promise: new Promise(() => {
            // Nunca resuelve
          }),
          async destroy() {
            destroyCalls += 1;
          },
        };
      },
    }),
  });
  assert.equal(timedOutAfterStart.ok, false);
  if (!timedOutAfterStart.ok) {
    assert.equal(timedOutAfterStart.error.code, "timeout");
  }
  assert.ok(destroyCalls >= 1, "Toda tarea iniciada debe destruirse al vencer el plazo");
});

test("sol-3: editar el texto del CV persiste cvTextChangedSinceProposal al recargar hasta reproponer hechos", () => {
  const storage = createMemoryStorage();
  let state = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv.pdf",
    pages: [{ pageNumber: 1, text: "Diseñé el servicio inicial de reportes en Node.js." }],
  }).state;
  assert.equal(state.cvTextChangedSinceProposal, false);

  state = transitionGuestState(state, {
    type: "UPDATE_CV_PAGE_TEXT",
    pageNumber: 1,
    text: "Construí la plataforma de facturación distribuida en Go.",
  }).state;
  assert.equal(state.cvTextChangedSinceProposal, true);

  // Simular recarga completa desde localStorage
  assert.equal(saveGuestState(storage, state), true);
  const reloaded = loadGuestState(storage);
  assert.equal(reloaded.status, "ok");
  assert.equal(reloaded.state.cvTextChangedSinceProposal, true);

  // Reproponer actualiza hechos al texto editado y limpia la bandera
  const reproposed = transitionGuestState(reloaded.state, {
    type: "PROPOSE_FACTS_FROM_CV",
  });
  assert.equal(reproposed.valid, true);
  assert.equal(reproposed.state.cvTextChangedSinceProposal, false);
  assert.equal(
    reproposed.state.facts[0]?.text,
    "Construí la plataforma de facturación distribuida en Go.",
  );
});

test("sol-4: quitar contacto entre separadores produce hechos literales separados sin unir experiencias", () => {
  const line =
    "Diseñé pruebas de pagos | contacto@example.org | Automaticé verificaciones de calidad";
  const stripped = stripContactFragments(line);
  assert.deepEqual(stripped.keptFragments, [
    "Diseñé pruebas de pagos",
    "Automaticé verificaciones de calidad",
  ]);
  assert.deepEqual(stripped.omittedFragments, ["contacto@example.org"]);

  const proposal = proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: line }],
    "qa-cv.pdf",
  );
  assert.deepEqual(
    proposal.facts.map((f) => f.text),
    ["Diseñé pruebas de pagos", "Automaticé verificaciones de calidad"],
  );
  assert.equal(
    proposal.facts.some(
      (f) => f.text.includes("Diseñé pruebas") && f.text.includes("Automaticé verificaciones"),
    ),
    false,
  );
});

test("sol-5: editar o añadir un hecho con colaboración exige aclarar atribución antes de confirmar", () => {
  const state = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv.pdf",
    pages: [{ pageNumber: 1, text: "Diseñé pruebas automáticas de extremo a extremo." }],
  }).state;

  const fact = state.facts[0]!;
  assert.equal(fact.ambiguous, false);

  // Editar el hecho pendiente para introducir colaboración
  const edited = transitionGuestState(state, {
    type: "EDIT_FACT",
    factId: fact.id,
    text: "Colaboré con el equipo para diseñar pruebas",
  });
  assert.equal(edited.valid, true);
  const updatedFact = edited.state.facts.find((f) => f.id === fact.id)!;
  assert.equal(updatedFact.ambiguous, true);
  assert.equal(updatedFact.status, "pendiente");
  assert.equal(updatedFact.attribution, "pendiente");

  // No se puede confirmar sin decidir yo / equipo
  const blockedConfirm = transitionGuestState(edited.state, {
    type: "CONFIRM_FACT",
    factId: fact.id,
  });
  assert.equal(blockedConfirm.valid, false);
  assert.equal(blockedConfirm.reason, "fact_requires_attribution");

  // Añadir manualmente un hecho con colaboración también queda pendiente y ambiguo
  const added = transitionGuestState(edited.state, {
    type: "ADD_CUSTOM_FACT",
    text: "Participación en el rediseño de la API de inventario.",
    confirmImmediately: true,
  });
  assert.equal(added.valid, true);
  const addedFact = added.state.facts.at(-1)!;
  assert.equal(addedFact.ambiguous, true);
  assert.equal(addedFact.status, "pendiente");
  assert.equal(addedFact.attribution, "pendiente");
});

test("sol-6: más de 25 hechos recorre todo el documento, conserva contactos posteriores y expone excedentes", () => {
  const page1Lines = Array.from(
    { length: 26 },
    (_, i) => `Automaticé el flujo técnico número ${i + 1} con pruebas reproducibles.`,
  ).join("\n");
  const page2Lines = [
    "Optimicé las consultas de facturación en PostgreSQL para el cierre mensual.",
    "Diseñé paneles de latencia por servicio con alertas tempranas.",
    "contacto-pagina2@ejemplo.invalid",
  ].join("\n");

  const proposal = proposeFactsFromCvPagesWithMeta(
    [
      { pageNumber: 1, text: page1Lines },
      { pageNumber: 2, text: page2Lines },
    ],
    "cv-extenso.pdf",
  );

  assert.equal(proposal.facts.length, 25);
  assert.equal(proposal.overflowFacts.length, 3);
  assert.equal(proposal.overflowFacts[1]?.sourcePage, 2);
  assert.ok(
    proposal.omittedContacts.some(
      (c) =>
        c.text === "contacto-pagina2@ejemplo.invalid" && c.sourcePage === 2,
    ),
    "Los contactos posteriores al hecho 25 deben seguir reportándose como omitidos",
  );

  // En el estado de práctica se guardan los excedentes y se pueden promover a pendientes
  const loaded = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv-extenso.pdf",
    pages: [
      { pageNumber: 1, text: page1Lines },
      { pageNumber: 2, text: page2Lines },
    ],
  });
  assert.equal(loaded.valid, true);
  assert.equal(loaded.state.facts.length, 25);
  assert.equal(loaded.state.overflowFacts.length, 3);

  const overflowId = loaded.state.overflowFacts[0]!.id;
  const promoted = transitionGuestState(loaded.state, {
    type: "PROMOTE_OVERFLOW_FACT",
    factId: overflowId,
  });
  assert.equal(promoted.valid, true);
  assert.equal(promoted.state.facts.length, 26);
  assert.equal(promoted.state.overflowFacts.length, 2);
  assert.equal(promoted.state.facts.at(-1)?.status, "pendiente");
});

test("sol-7: con Daniela activa, escribir puesto propio se conserva al pasar a PDF o Sin CV sin heredar el de Daniela", () => {
  // Caso A: sin editar puesto, al pasar de Daniela a PDF propio NO se hereda "Backend Engineer, remoto"
  const danielaUntouched = createInitialGuestState();
  const toOwnPdf = transitionGuestState(danielaUntouched, {
    type: "LOAD_CV_PREPARATION",
    fileName: "mio.pdf",
    pages: [{ pageNumber: 1, text: "Automaticé pruebas de integración en Python desde 2023." }],
  });
  assert.equal(toOwnPdf.valid, true);
  assert.equal(toOwnPdf.state.targetRole, "");
  assert.equal(toOwnPdf.state.vacancyText, "");

  // Caso B: con Daniela activa, la persona escribe su puesto y sube PDF propio -> se conserva
  const danielaWithUserVacancy = transitionGuestState(danielaUntouched, {
    type: "UPDATE_VACANCY",
    vacancyText: "Staff QA Automation Engineer (Remoto)",
  }).state;
  const pdfKeepingVacancy = transitionGuestState(danielaWithUserVacancy, {
    type: "LOAD_CV_PREPARATION",
    fileName: "mio.pdf",
    pages: [{ pageNumber: 1, text: "Automaticé pruebas de integración en Python desde 2023." }],
  });
  assert.equal(pdfKeepingVacancy.valid, true);
  assert.equal(
    pdfKeepingVacancy.state.targetRole,
    "Staff QA Automation Engineer (Remoto)",
  );
  assert.equal(
    pdfKeepingVacancy.state.vacancyText,
    "Staff QA Automation Engineer (Remoto)",
  );

  // Caso C: con Daniela activa, la persona escribe su puesto y sigue en Sin CV -> también se conserva
  const danielaToNoCv = transitionGuestState(danielaWithUserVacancy, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 0,
    text: "Trabajo como ingeniero de confiabilidad desde 2022.",
  }).state;
  const submittedNoCv = transitionGuestState(danielaToNoCv, {
    type: "SUBMIT_GUIDED_ANSWERS",
  });
  assert.equal(submittedNoCv.valid, true);
  assert.equal(
    submittedNoCv.state.targetRole,
    "Staff QA Automation Engineer (Remoto)",
  );
  assert.equal(
    submittedNoCv.state.vacancyText,
    "Staff QA Automation Engineer (Remoto)",
  );
});

test("sol-8: reemplazar preparación exige confirmación contra el estado guardado actual", () => {
  // Simula que otra pestaña guardó una preparación mientras esta pestaña leía un archivo
  const otherTabSaved = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "otra-pestana.pdf",
    pages: [{ pageNumber: 1, text: "Diseñé servicios en Rust para procesamiento de eventos." }],
  }).state;

  // Intentar cargar otro archivo sin confirmación explícita debe bloquearse y conservar el trabajo
  const blocked = transitionGuestState(otherTabSaved, {
    type: "LOAD_CV_PREPARATION",
    fileName: "reemplazo.pdf",
    pages: [{ pageNumber: 1, text: "Migré aplicaciones móviles a React Native." }],
    confirmReplaceWork: false,
  });
  assert.equal(blocked.valid, false);
  assert.equal(blocked.reason, "active_work_exists");
  assert.equal(blocked.state.cvFileName, "otra-pestana.pdf");
});

test("sol-9: /api/pdf-worker responde 404 sin caché ante versión distinta y el adaptador devuelve worker_load_failed", async () => {
  const { GET } = await import("../src/app/api/pdf-worker/route.ts");
  const pkg = JSON.parse(
    readFileSync(resolve(process.cwd(), "node_modules/pdfjs-dist/package.json"), "utf8"),
  ) as { version: string };

  const makeNextReq = (urlStr: string) =>
    ({
      nextUrl: new URL(urlStr),
      headers: new Headers(),
    }) as Parameters<typeof GET>[0];

  const wrongVersionRes = await GET(
    makeNextReq("http://localhost:3000/api/pdf-worker?v=0.0.1-stale"),
  );
  assert.equal(wrongVersionRes.status, 404);
  assert.equal(wrongVersionRes.headers.get("cache-control"), "no-store");

  const exactVersionRes = await GET(
    makeNextReq(`http://localhost:3000/api/pdf-worker?v=${pkg.version}`),
  );
  assert.equal(exactVersionRes.status, 200);
  assert.equal(
    exactVersionRes.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );

  const unversionedRes = await GET(
    makeNextReq("http://localhost:3000/api/pdf-worker"),
  );
  assert.equal(unversionedRes.status, 200);
  assert.equal(
    unversionedRes.headers.get("cache-control"),
    "public, max-age=0, must-revalidate",
  );

  // El adaptador distingue fallo de carga del worker frente a PDF dañado
  const validHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
  const workerErrRes = await extractCvFromBytes(validHeader, "valido.pdf", {
    loadPdfJs: async () => ({
      getDocument() {
        return {
          promise: Promise.reject(
            new Error(
              'Setting up fake worker failed: "Failed to fetch dynamically imported module: /api/pdf-worker?v=old"',
            ),
          ),
          async destroy() {},
        };
      },
    }),
  });
  assert.equal(workerErrRes.ok, false);
  if (!workerErrRes.ok) {
    assert.equal(workerErrRes.error.code, "worker_load_failed");
  }
});

test("sol-10: cancelar durante la lectura en curso detiene páginas siguientes y destruye la tarea", async () => {
  const bytes = loadFixtureBytes("cv-una-columna.pdf");
  const controller = new AbortController();
  const visitedPages: number[] = [];

  const inFlightCancel = await extractCvFromBytes(bytes, "cv-una-columna.pdf", {
    signal: controller.signal,
    onProgress: ({ currentPage }) => {
      visitedPages.push(currentPage);
      if (currentPage === 1) {
        controller.abort();
      }
    },
  });

  assert.equal(inFlightCancel.ok, false);
  if (!inFlightCancel.ok) {
    assert.equal(inFlightCancel.error.code, "cancelled");
  }
  assert.deepEqual(visitedPages, [1]);

  // También verifica que una tarea pendiente en curso se destruye al abortar
  let destroyCalls = 0;
  const controller2 = new AbortController();
  const validHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
  const pendingCancelPromise = extractCvFromBytes(validHeader, "en-curso.pdf", {
    signal: controller2.signal,
    loadPdfJs: async () => ({
      getDocument() {
        setTimeout(() => controller2.abort(), 10);
        return {
          promise: new Promise(() => {}),
          async destroy() {
            destroyCalls += 1;
          },
        };
      },
    }),
  });
  const pendingRes = await pendingCancelPromise;
  assert.equal(pendingRes.ok, false);
  if (!pendingRes.ok) {
    assert.equal(pendingRes.error.code, "cancelled");
  }
  assert.ok(destroyCalls >= 1);
});

test("sol-11: puesto de dos líneas en LibreOffice con paréntesis abierto o guion final no se corta", async () => {
  const bytes = loadFixtureBytes("cv-vinetas-multilinea.pdf");
  const result = await extractCvFromBytes(bytes, "cv-vinetas-multilinea.pdf");
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  const proposal = proposeFactsFromCvPagesWithMeta(
    result.pages,
    result.fileName,
  );
  assert.ok(
    proposal.facts.some(
      (f) =>
        f.text ===
        "Nube Ejemplo S.A. — Ingeniera de plataforma en infraestructura (2021 – actualidad)",
    ),
    `El puesto de dos líneas no debe cortarse en «(2021 –». Recibido:\n${proposal.facts.map((f) => f.text).join("\n")}`,
  );
});

// =========================================================================
// Pruebas de regresión para la revisión 2 de Sol (c1f7795)
// =========================================================================

test("sol2-1: plazo monotónico evita arrancar getDocument con hilo ocupado y detiene entre páginas", async () => {
  const validHeader = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a,
  ]);

  // Parte A: el hilo se bloquea síncronamente dentro de loadPdfJs más allá del plazo
  // antes de que el temporizador setTimeout tenga oportunidad de ejecutarse.
  let getDocumentCalled = false;
  const blockedThreadResult = await extractCvFromBytes(
    validHeader,
    "bloqueado.pdf",
    {
      timeoutMs: 10,
      loadPdfJs: async () => {
        const start = performance.now();
        while (performance.now() - start < 35) {
          // Simula hilo principal ocupado durante la carga del módulo
        }
        return {
          getDocument() {
            getDocumentCalled = true;
            return {
              promise: new Promise(() => {}),
              async destroy() {},
            };
          },
        };
      },
    },
  );
  assert.equal(blockedThreadResult.ok, false);
  if (!blockedThreadResult.ok) {
    assert.equal(blockedThreadResult.error.code, "timeout");
  }
  assert.equal(
    getDocumentCalled,
    false,
    "getDocument no debe arrancar cuando el reloj monotónico ya superó el plazo",
  );

  // Parte B: el reloj monotónico vence entre página 1 y página 2 sin esperar a setTimeout.
  let fakeClock = 1000;
  const pagesRead: number[] = [];
  let destroyed = 0;
  const betweenPagesResult = await extractCvFromBytes(
    validHeader,
    "multipagina.pdf",
    {
      timeoutMs: 50,
      nowMs: () => fakeClock,
      loadPdfJs: async () => ({
        getDocument() {
          return {
            promise: Promise.resolve({
              numPages: 3,
              async getPage(pageNumber: number) {
                pagesRead.push(pageNumber);
                return {
                  getViewport() {
                    return { width: 600, height: 800 };
                  },
                  async getTextContent() {
                    // Avanza el reloj monotónico al terminar la página 1 más allá del límite
                    fakeClock += 80;
                    return {
                      items: [
                        {
                          str: `Experiencia relevante en página ${pageNumber} con PostgreSQL.`,
                          transform: [1, 0, 0, 11, 50, 700],
                          width: 240,
                          height: 11,
                          hasEOL: true,
                        },
                      ],
                    };
                  },
                  cleanup() {},
                };
              },
            }),
            async destroy() {
              destroyed += 1;
            },
          };
        },
      }),
    },
  );

  assert.equal(betweenPagesResult.ok, false);
  if (!betweenPagesResult.ok) {
    assert.equal(betweenPagesResult.error.code, "timeout");
  }
  assert.deepEqual(pagesRead, [1]);
  assert.ok(destroyed >= 1);
});

test("sol2-2: texto editado bloquea confirmar, atribuir y excedentes en la política de pantalla y en la máquina", () => {
  const lines = [
    "Lideré la migración del servicio de pagos a Node.js durante 2023.",
    "Participé en la optimización de consultas críticas en PostgreSQL.",
    ...Array.from(
      { length: 26 },
      (_, idx) =>
        `Implementé módulo técnico número ${idx + 1} con pruebas automáticas.`,
    ),
  ];

  const loaded = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv-edicion.pdf",
    pages: [{ pageNumber: 1, text: lines.join("\n") }],
  });
  assert.equal(loaded.valid, true);
  assert.ok(loaded.state.overflowFacts.length > 0);

  // Confirmar un hecho antes de editar el texto del CV
  const firstRegular = loaded.state.facts.find((f) => !f.ambiguous);
  const secondRegular = loaded.state.facts.find(
    (f) => !f.ambiguous && f.id !== firstRegular?.id,
  );
  const ambiguousFact = loaded.state.facts.find((f) => f.ambiguous);
  const overflowFact = loaded.state.overflowFacts[0];
  assert.ok(firstRegular && secondRegular && ambiguousFact && overflowFact);

  const withOneConfirmed = transitionGuestState(loaded.state, {
    type: "CONFIRM_FACT",
    factId: firstRegular.id,
  }).state;
  assert.equal(getConfirmedFacts(withOneConfirmed.facts).length, 1);

  // Editar el texto del CV sin volver a proponer
  const edited = transitionGuestState(withOneConfirmed, {
    type: "UPDATE_CV_PAGE_TEXT",
    pageNumber: 1,
    text: `${lines.join("\n")}\nDiseñé alertas de latencia en Grafana.`,
  }).state;

  // 1) Política pura usada por /hechos
  const stalePolicy = getFactsScreenPolicy(edited);
  assert.equal(stalePolicy.proposalStale, true);
  assert.equal(stalePolicy.canConfirmPendingProposal, false);
  assert.equal(stalePolicy.canDecideProposalAttribution, false);
  assert.equal(stalePolicy.canPromoteOverflow, false);
  assert.equal(stalePolicy.primaryAction, "update_from_cv");

  // Los hechos ya confirmados siguen visibles hasta que la persona decida actualizar
  assert.equal(getConfirmedFacts(edited.facts).length, 1);
  assert.equal(getConfirmedFacts(edited.facts)[0]?.id, firstRegular.id);

  // 2) Máquina de estados bloquea confirmar, atribuir y añadir excedentes
  const confirmBlocked = transitionGuestState(edited, {
    type: "CONFIRM_FACT",
    factId: secondRegular.id,
  });
  assert.equal(confirmBlocked.valid, false);
  assert.equal(confirmBlocked.reason, "cv_text_changed");

  const attrBlocked = transitionGuestState(edited, {
    type: "DECIDE_FACT_ATTRIBUTION",
    factId: ambiguousFact.id,
    decision: "yo",
  });
  assert.equal(attrBlocked.valid, false);
  assert.equal(attrBlocked.reason, "cv_text_changed");

  const promoteOneBlocked = transitionGuestState(edited, {
    type: "PROMOTE_OVERFLOW_FACT",
    factId: overflowFact.id,
  });
  assert.equal(promoteOneBlocked.valid, false);
  assert.equal(promoteOneBlocked.reason, "cv_text_changed");

  const promoteAllBlocked = transitionGuestState(edited, {
    type: "PROMOTE_ALL_OVERFLOW_FACTS",
  });
  assert.equal(promoteAllBlocked.valid, false);
  assert.equal(promoteAllBlocked.reason, "cv_text_changed");

  // Tras actualizar propuestas desde el texto editado, la política desbloquea la confirmación
  const updated = transitionGuestState(edited, {
    type: "PROPOSE_FACTS_FROM_CV",
    confirmReplaceWork: true,
  });
  assert.equal(updated.valid, true);
  const freshPolicy = getFactsScreenPolicy(updated.state);
  assert.equal(freshPolicy.proposalStale, false);
  assert.equal(freshPolicy.canConfirmPendingProposal, true);
  assert.equal(freshPolicy.canDecideProposalAttribution, true);
  assert.equal(freshPolicy.canPromoteOverflow, true);
});

test("sol2-3: fragmentos cortos como «Lideré QA» y líneas cortas aparecen en omitidos sin incluir encabezados, nombre ni fechas", () => {
  const cvText = [
    "Ana Pérez",
    "Experiencia profesional",
    "2021 - 2024",
    "Lideré QA | contacto@example.org | Automaticé pruebas de calidad en Python",
    "Migré microservicios",
    "Pág. 1 de 1",
  ].join("\n");

  const proposal = proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: cvText }],
    "ana.pdf",
  );

  assert.deepEqual(
    proposal.facts.map((f) => f.text),
    ["Automaticé pruebas de calidad en Python"],
  );
  assert.ok(
    proposal.omittedContacts.some(
      (item) =>
        item.text === "contacto@example.org" && item.reason === "contact",
    ),
  );
  assert.ok(
    proposal.omittedShortFragments.some(
      (item) =>
        item.text === "Lideré QA" &&
        item.reason === "too_short" &&
        item.sourcePage === 1,
    ),
    "«Lideré QA» no debe desaparecer en silencio",
  );
  assert.ok(
    proposal.omittedShortFragments.some(
      (item) =>
        item.text === "Migré microservicios" && item.reason === "too_short",
    ),
    "Una línea corta del CV también debe aparecer en omitidos",
  );

  // Encabezados, nombre de cabecera, fechas sueltas y marcador de página NO deben aparecer como omitidos cortos
  const shortTexts = proposal.omittedShortFragments.map((item) => item.text);
  assert.equal(shortTexts.includes("Ana Pérez"), false);
  assert.equal(shortTexts.includes("Experiencia profesional"), false);
  assert.equal(shortTexts.includes("2021 - 2024"), false);
  assert.equal(shortTexts.includes("Pág. 1 de 1"), false);

  // Al cargar en la máquina, se persiste omittedShortFragments, se puede añadir como hecho pendiente y se borra al limpiar
  const loaded = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "ana.pdf",
    pages: [{ pageNumber: 1, text: cvText }],
  }).state;
  assert.equal(loaded.omittedShortFragments.length, 2);

  const shortItem = loaded.omittedShortFragments.find(
    (item) => item.text === "Lideré QA",
  );
  assert.ok(shortItem);
  const added = transitionGuestState(loaded, {
    type: "ADD_CUSTOM_FACT",
    text: shortItem.text,
    confirmImmediately: false,
    sourceRef: shortItem.sourceRef,
    sourcePage: shortItem.sourcePage,
  });
  assert.equal(added.valid, true);
  const addedFact = added.state.facts.find((f) => f.text === "Lideré QA");
  assert.ok(addedFact);
  assert.equal(addedFact.status, "pendiente");
  assert.equal(addedFact.sourceRef, "ana.pdf · pág. 1");

  const cleared = transitionGuestState(added.state, {
    type: "CLEAR_ALL_DATA",
  }).state;
  assert.deepEqual(cleared.omittedShortFragments, []);
});

test("sol2-4: editar una colaboración ya atribuida a «yo» vuelve a pedir aclaración si conserva señal de colaboración", () => {
  const loaded = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "colab.pdf",
    pages: [
      {
        pageNumber: 1,
        text: "Participé en la migración del servicio de pagos a Node.js.",
      },
    ],
  }).state;

  const colabFact = loaded.facts[0];
  assert.ok(colabFact && colabFact.ambiguous);

  const attributed = transitionGuestState(loaded, {
    type: "DECIDE_FACT_ATTRIBUTION",
    factId: colabFact.id,
    decision: "yo",
  }).state;
  assert.equal(attributed.facts[0]?.status, "confirmado");
  assert.equal(attributed.facts[0]?.attribution, "yo");

  // Editar el texto para describir otra colaboración debe invalidar la atribución y confirmación previas
  const edited = transitionGuestState(attributed, {
    type: "EDIT_FACT",
    factId: colabFact.id,
    text: "Colaboré en el rediseño de alertas de observabilidad en Grafana.",
  });
  assert.equal(edited.valid, true);
  assert.equal(edited.state.facts[0]?.ambiguous, true);
  assert.equal(edited.state.facts[0]?.status, "pendiente");
  assert.equal(edited.state.facts[0]?.attribution, "pendiente");

  // Confirmar directamente sin volver a aclarar debe rechazarse
  const confirmWithoutAttribution = transitionGuestState(edited.state, {
    type: "CONFIRM_FACT",
    factId: colabFact.id,
  });
  assert.equal(confirmWithoutAttribution.valid, false);
  assert.equal(confirmWithoutAttribution.reason, "fact_requires_attribution");
});

test("sol2-5: autorización de reemplazo entre dos pestañas solo vale para el estado exacto visto al confirmar", () => {
  const stateA = transitionGuestState(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv-a.pdf",
    pages: [
      {
        pageNumber: 1,
        text: "Diseñé servicios backend en Go para facturación electrónica.",
      },
    ],
  }).state;

  // Pestaña 1 autoriza reemplazar stateA
  const tokenForStateA = getGuestStateReplaceToken(stateA);
  assert.equal(
    evaluateCvReplacementAuthorization(stateA, tokenForStateA),
    "allow",
  );

  // Antes de terminar la lectura, pestaña 2 guarda un cambio (p. ej. confirma un hecho o carga otro CV)
  const stateB = transitionGuestState(stateA, {
    type: "CONFIRM_FACT",
    factId: stateA.facts[0]!.id,
  }).state;

  // La regla de pantalla y la máquina rechazan sobrescribir stateB con la autorización de stateA
  assert.equal(
    evaluateCvReplacementAuthorization(stateB, tokenForStateA),
    "needs_confirmation",
  );
  const blocked = transitionGuestState(stateB, {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv-b.pdf",
    pages: [
      {
        pageNumber: 1,
        text: "Construí pipelines de datos en Python con Airflow.",
      },
    ],
    confirmReplaceWork: true,
    expectedStateToken: tokenForStateA,
  });
  assert.equal(blocked.valid, false);
  assert.equal(blocked.reason, "active_work_exists");
  assert.equal(blocked.state.cvFileName, "cv-a.pdf");
  assert.equal(getConfirmedFacts(blocked.state.facts).length, 1);

  // Confirmar de nuevo con la huella exacta de stateB sí permite reemplazar
  const tokenForStateB = getGuestStateReplaceToken(stateB);
  assert.equal(
    evaluateCvReplacementAuthorization(stateB, tokenForStateB),
    "allow",
  );
  const allowed = transitionGuestState(stateB, {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv-b.pdf",
    pages: [
      {
        pageNumber: 1,
        text: "Construí pipelines de datos en Python con Airflow.",
      },
    ],
    confirmReplaceWork: true,
    expectedStateToken: tokenForStateB,
  });
  assert.equal(allowed.valid, true);
  assert.equal(allowed.state.cvFileName, "cv-b.pdf");
});

test("sol2-6: vacante guardada por versión anterior sin vacancyEditedByUser sigue visible tras recargar", () => {
  // Snapshot v2 guardado antes de introducir la marca vacancyEditedByUser
  const legacyDanielaState = {
    ...createInitialGuestState(),
    targetRole: "Staff Platform Engineer (Remoto)",
    vacancyText: "Staff Platform Engineer (Remoto)",
  };
  const { vacancyEditedByUser: _omitted, ...legacyWithoutFlag } =
    legacyDanielaState;
  void _omitted;

  const rawLegacy = JSON.stringify({
    schemaVersion: GUEST_SCHEMA_VERSION,
    state: legacyWithoutFlag,
  });

  const deserialized = deserializeGuestState(rawLegacy);
  assert.equal(deserialized.status, "ok");
  assert.equal(deserialized.state.vacancyEditedByUser, true);
  assert.equal(
    deserialized.state.vacancyText,
    "Staff Platform Engineer (Remoto)",
  );
  assert.equal(
    getObjectiveVacancyInputValue(deserialized.state),
    "Staff Platform Engineer (Remoto)",
  );

  // En cambio, el puesto por defecto de Daniela sin editar sigue sin mostrarse como vacante propia
  const untouchedDaniela = createInitialGuestState();
  const { vacancyEditedByUser: _omitted2, ...legacyUntouched } =
    untouchedDaniela;
  void _omitted2;
  const untouchedLoaded = deserializeGuestState(
    JSON.stringify({
      schemaVersion: GUEST_SCHEMA_VERSION,
      state: legacyUntouched,
    }),
  );
  assert.equal(untouchedLoaded.status, "ok");
  assert.equal(untouchedLoaded.state.vacancyEditedByUser, false);
  assert.equal(getObjectiveVacancyInputValue(untouchedLoaded.state), "");
});
