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

test("la función no usa red, claves ni almacenamiento", () => {
  const dirs = ["src/lib/agent-handoff", "src/components/agent", "src/app/agente"];
  for (const dir of dirs) {
    const url = new URL(`../${dir}/`, import.meta.url);
    for (const name of readdirSync(url).filter((n) => /\.tsx?$/.test(n))) {
      assert.doesNotMatch(
        readFileSync(new URL(name, url), "utf8"),
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML|process\.env|dispatch\(/,
        `${dir}/${name}`,
      );
    }
  }
});

// Sin personName, CV ni nombre de archivo: solo el propio texto.
function cleaned(text: string): string {
  const context = buildAgentContext(custom({ facts: [fact(text)] }));
  return context.facts[0]?.text ?? "";
}

function assertRemoved(cases: readonly (readonly [string, string])[]) {
  for (const [text, secret] of cases) {
    assert.ok(!cleaned(text).includes(secret), `${text} → ${cleaned(text)}`);
  }
}

test("1: quita el nombre aunque no se conozca de antemano", () => {
  assertRemoved([
    ["Soy Ana, desarrolladora web", "Ana"],
    ["Soy Ana y Scrum Master", "Ana"],
    ["Desarrolladora | Ana López", "Ana López"],
    ["Ana López | Backend Developer", "Ana López"],
    ["Desarrolladora - Ana López", "López"],
    ["SOY ANA LÓPEZ", "ANA"],
  ]);
  assert.match(cleaned("Soy Ana, desarrolladora web"), /desarrolladora web/);
});

test("2: quita un correo partido por un espacio", () => {
  assertRemoved([
    ["Desarrolladora | ana.lopez @gmail.com", "gmail"],
    ["Desarrolladora | ana.lopez@ gmail.com", "lopez"],
    ["Desarrolladora | ana.lopez @ gmail .com", "lopez"],
  ]);
});

test("3: quita teléfonos con puntos o terminados en 000", () => {
  assertRemoved([
    ["Desarrolladora | 612.345.678", "612"],
    ["Desarrolladora | 612 345 000", "612"],
    ["Desarrolladora | 55.12.34.56.78", "55.12"],
  ]);
});

test("4: quita dominios personales y alias sin conocer el nombre", () => {
  assertRemoved([
    ["Mi portafolio es alopez.dev", "alopez"],
    ["Mi web es alopez.com", "alopez"],
    ["Desarrolladora | alopez.net", "alopez"],
    ["Contacto por Telegram @alopez", "alopez"],
    ["Telegram @ALopez para hablar", "ALopez"],
    ["Desarrolladora | @ana.lopez", "ana.lopez"],
    ["Desarrolladora | @ALopez", "ALopez"],
    ["Mi GitHub es @ALopez", "ALopez"],
    ["Más en alopez.com", "alopez"],
    ["Desarrolladora, alopez.github.io", "alopez"],
    ["Portafolio alopez.io", "alopez"],
  ]);
});

test("5: un puesto tras «Soy» no es un nombre", () => {
  for (const role of [
    "Soy QA Automation Engineer",
    "Soy AWS Certified Solutions Architect",
    "Soy Ingeniera de Software",
    "Soy UX Researcher",
    "Soy QA",
  ]) {
    assert.equal(cleaned(role), role);
  }
});

test("1: quita un nombre junto a un puesto con coma o guion", () => {
  assertRemoved(
    [
      "Ana López, desarrolladora",
      "Ana López - Desarrolladora",
      "Ana López – Desarrolladora",
      "Ana López — Desarrolladora",
      "Desarrolladora, Ana López",
      "Desarrolladora web, Ana María López, Madrid",
      "Ana López, desarrolladora web con cinco años de experiencia",
      "Ana López, Marketing Manager",
      "Madrid | Desarrolladora, Ana López",
    ].map((text) => [text, "López"] as const),
  );
  const context = buildAgentContext(
    custom({
      vacancyText: "Desarrolladora, Ana López",
      facts: [fact("Migré los pagos.")],
    }),
  );
  assert.equal(context.role, "Desarrolladora, [nombre omitido]");
});

test("coma y guion no rompen frases normales", () => {
  for (const text of [
    "Lideré QA, Scrum y soporte",
    "Senior Backend Engineer - Python",
    "Desarrolladora, equipo de Datos",
    "Implementé Power BI, Azure DevOps y Jenkins",
    "Trabajé como analista, con Google Cloud y SQL Server",
    "Fui tester, Mercado Libre fue el cliente.",
    "Trabajé como analista, Mercado Libre",
  ]) {
    assert.equal(cleaned(text), text);
  }
  const context = buildAgentContext(
    custom({
      vacancyText: "Backend Engineer - Globant",
      facts: [fact("Trabajé con Globant.")],
    }),
  );
  assert.equal(context.role, "Backend Engineer - Globant");
  assert.equal(context.redactedFacts, 0);
});

test("conserva el texto técnico corriente", () => {
  for (const text of [
    "Migré el backend a Node.js.",
    "Desarrollé APIs en ASP.NET.",
    "Desarrollador | ASP.NET",
    "Usé socket.io para el chat.",
    "Atendí 1.200.000 usuarios.",
    "Gestioné 15.000.000 registros y 150.000.000 eventos.",
    "reduje 30% en 2021-2023",
    "Configuré el servidor 10.0.0.1 y el 192.168.100.200.",
    "Publiqué componentes con @angular/core.",
    "Usé @Transactional, @property y reglas @media.",
    "Desarrollé el formulario de contacto en ASP.NET.",
    "Soy Scrum Master",
    "Soy Backend Developer",
    "Usé draw.io y socket.io.",
  ]) {
    assert.equal(cleaned(text), text);
  }
});
