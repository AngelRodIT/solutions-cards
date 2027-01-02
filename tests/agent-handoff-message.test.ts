import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  SUMMARY_FORMAT,
  TEAM_NOTE,
  buildAgentContext,
  buildAgentMessage,
} from "../src/lib/agent-handoff/index.ts";
import {
  createEmptyGuestState,
  createInitialGuestState,
  transitionGuestState,
  type GuestPracticeState,
  type PracticeFact,
} from "../src/lib/practice/index.ts";

function fact(text: string, extra: Partial<PracticeFact> = {}): PracticeFact {
  return {
    id: text,
    text,
    defaultText: text,
    sourceRef: "cv.pdf · pág. 1",
    sourceExcerpt: text,
    status: "confirmado",
    editable: true,
    ambiguous: false,
    version: 1,
    ...extra,
  };
}

function custom(extra: Partial<GuestPracticeState>): GuestPracticeState {
  return { ...createEmptyGuestState(), ...extra };
}

function message(state: GuestPracticeState): string {
  const result = buildAgentMessage(buildAgentContext(state));
  assert.notEqual(result, null);
  return result!;
}

test("lleva puesto, hechos confirmados, reglas y formato, sin el nombre", () => {
  const text = message(createInitialGuestState());
  assert.match(text, /Backend Engineer, remoto/);
  assert.match(text, /Migré el servicio de pagos/);
  assert.match(text, /añadí índices en PostgreSQL/);
  assert.match(text, /Reglas de la entrevista/);
  assert.ok(text.includes(SUMMARY_FORMAT));
  assert.doesNotMatch(text, /Participé en la reducción/, "pendiente");
  assert.doesNotMatch(text, /Daniela|Ríos/);
});

test("un logro del equipo se describe como del equipo", () => {
  const decided = transitionGuestState(createInitialGuestState(), {
    type: "DECIDE_AMBIGUOUS_FACT",
    decision: "equipo",
  }).state;
  assert.ok(
    message(decided).includes(
      `El equipo redujo el tiempo de respuesta. ${TEAM_NOTE}`,
    ),
  );

  const own = message(
    custom({
      facts: [
        fact("Participé en la migración a Kubernetes.", {
          ambiguous: true,
          attribution: "equipo",
        }),
        fact("Colaboré en el monitoreo.", {
          ambiguous: true,
          attribution: "yo",
        }),
      ],
    }),
  );
  assert.ok(own.includes(`a Kubernetes. ${TEAM_NOTE}`));
  assert.ok(own.includes("2. Colaboré en el monitoreo.\n"));
});

test("sin hechos confirmados no hay mensaje", () => {
  assert.equal(
    buildAgentMessage(buildAgentContext(createEmptyGuestState())),
    null,
  );
  const state = custom({
    facts: [
      fact("Pendiente de revisar.", { status: "pendiente" }),
      fact("Descartado.", { status: "descartado" }),
      fact("omar@example.org"),
    ],
  });
  assert.equal(buildAgentMessage(buildAgentContext(state)), null);
});

test("quita contacto dentro de un hecho y del puesto sin perder la experiencia", () => {
  const secrets = [
    "omar.velez@example.org",
    "https://omarvelez.dev/cv",
    "www.omar.example.com",
    "linkedin.com/in/omarvelez",
    "+52 55 1234 5678",
    "612 345 678",
    "55-1234-5678",
    "5512345678",
    "@omarvelez",
    "omarvelez.dev",
  ];
  for (const secret of secrets) {
    const state = custom({
      vacancyText: `Backend Engineer ${secret}`,
      personName: "Omar Vélez",
      facts: [fact(`Migré los pagos a Node.js, más en ${secret} desde 2021.`)],
    });
    const context = buildAgentContext(state);
    const text = message(state);
    assert.ok(!text.includes(secret), `${secret}\n${text}`);
    assert.match(text, /Migré los pagos a Node\.js/, secret);
    assert.match(context.role, /^Backend Engineer/, secret);
    assert.equal(context.redactedFacts, 1, secret);
  }
});

test("quita líneas de contacto y direcciones", () => {
  const text = message(
    custom({
      vacancyText: "Correo: rrhh@example.com\nData Engineer\nMás texto",
      facts: [
        fact("Dirección: Calle Mayor 12"),
        fact("Vivo en Avenida Siempre Viva 742. Automaticé despliegues."),
      ],
    }),
  );
  assert.match(text, /para este puesto: Data Engineer\n/);
  assert.doesNotMatch(text, /Calle Mayor|Siempre Viva|rrhh/);
  assert.match(text, /Automaticé despliegues/);
});

test("no confunde métricas, fechas ni tecnologías con contacto", () => {
  const facts = [
    "Procesé 1.500.000 eventos diarios entre 2019 - 2023.",
    "Atendí 10 000 000 peticiones con Node.js y socket.io.",
    "Usé @Transactional y @types/node en ASP.NET.",
    "Publiqué el 2021-03-15 la versión 12.4.1 para 120000000 registros.",
    "Bajé la latencia de 1200 ms a 300 ms.",
    "Usé @nestjs/core.js en 3 servicios.",
  ];
  const context = buildAgentContext(
    custom({ personName: "Omar Vélez", facts: facts.map((f) => fact(f)) }),
  );
  assert.deepEqual(
    context.facts.map((f) => f.text),
    facts,
  );
  assert.equal(context.redactedFacts, 0);
});

test("quita el nombre de un CV propio aunque el estado no lo guarde", () => {
  const cases: readonly Partial<GuestPracticeState>[] = [
    {
      cvPages: [
        {
          pageNumber: 1,
          text: "MARÍA JOSÉ PÉREZ CAMPOS\nDesarrolladora Backend | maria@example.org",
        },
      ],
    },
    { cvFileName: "CV_María_Pérez_Campos.pdf" },
    { guidedAnswers: ["Me llamo María Pérez Campos.", "", ""] },
    { vacancyText: "Nombre: María Pérez Campos\nBackend Engineer" },
  ];
  for (const source of cases) {
    const text = message(
      custom({
        ...source,
        facts: [
          fact("María Pérez desarrolló los campos del formulario en React."),
          fact("La guía de maria perez documenta la API."),
        ],
      }),
    );
    assert.doesNotMatch(text, /María Pérez|maria perez/i, JSON.stringify(source));
    assert.match(text, /desarrolló los campos del formulario en React/);
    assert.match(text, /documenta la API/);
  }
});

test("un puesto o un archivo sin nombre no borra tecnologías", () => {
  const context = buildAgentContext(
    custom({
      cvFileName: "CV_Backend_Engineer_Final.pdf",
      cvPages: [{ pageNumber: 1, text: "Backend Developer\nSoy Full Stack" }],
      vacancyText: "Backend Engineer",
      facts: [fact("Soy Backend Developer y uso React Native en Backend.")],
    }),
  );
  assert.equal(context.redactedFacts, 0);
});

test("la función no usa red, claves ni almacenamiento directo", () => {
  const dirs = ["src/lib/agent-handoff", "src/components/agent", "src/app/agente"];
  for (const dir of dirs) {
    const url = new URL(`../${dir}/`, import.meta.url);
    for (const name of readdirSync(url).filter((n) => /\.tsx?$/.test(n))) {
      const source = readFileSync(new URL(name, url), "utf8");
      assert.doesNotMatch(
        source,
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML|process\.env/,
        `${dir}/${name}`,
      );
      if (dir !== "src/components/agent") {
        assert.doesNotMatch(source, /\bdispatch\(/, `${dir}/${name}`);
      }
    }
  }
});
