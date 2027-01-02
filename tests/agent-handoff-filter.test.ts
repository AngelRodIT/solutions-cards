import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAgentContext } from "../src/lib/agent-handoff/index.ts";
import {
  createEmptyGuestState,
  type GuestPracticeState,
} from "../src/lib/practice/index.ts";

// Sin personName, CV ni nombre de archivo: solo el propio texto.
function withText(text: string, vacancyText = ""): GuestPracticeState {
  return {
    ...createEmptyGuestState(),
    vacancyText,
    facts: [
      {
        id: "f",
        text,
        defaultText: text,
        sourceRef: "cv.pdf · pág. 1",
        sourceExcerpt: text,
        status: "confirmado",
        editable: true,
        ambiguous: false,
        version: 1,
      },
    ],
  };
}

const N = "[nombre omitido]";
const C = "[dato de contacto omitido]";
const INTACT = null;

/** Entrada y texto que sale de la app; `INTACT` exige que no cambie. */
const CASES: readonly (readonly [string, string | null])[] = [
  // Nombre presentado
  ["Soy Ana, desarrolladora web", `Soy ${N}, desarrolladora web`],
  ["Soy Ana.", `Soy ${N}.`],
  ["Hola, soy Ana", `Hola, soy ${N}`],
  ["Soy Ana y Scrum Master", `Soy ${N} y Scrum Master`],
  ["SOY ANA LÓPEZ", `SOY ${N}`],
  ["Soy Ana López de Sistemas y lidero soporte.", `Soy ${N} de Sistemas y lidero soporte.`],
  ["Soy Ana López de QA y hago pruebas automatizadas.", `Soy ${N} de QA y hago pruebas automatizadas.`],
  ["Soy Ana LÓPEZ y trabajo en soporte", `Soy ${N} y trabajo en soporte`],
  ["Soy ANA López, analista", `Soy ${N}, analista`],
  ["Soy Ana López QA", `Soy ${N} QA`],
  ["Soy María de la Cruz y lidero QA", `Soy ${N} y lidero QA`],
  ["Soy Juan Pérez del Río, analista", `Soy ${N}, analista`],
  ["Soy María de los Ángeles Pérez", `Soy ${N}`],
  ["Soy Juan De La Cruz", `Soy ${N}`],
  ["Soy Juan P. Pérez", `Soy ${N} P. ${N}`],
  ["Me llamo María del RÍO y trabajo en soporte", `Me llamo ${N} y trabajo en soporte`],
  ["Mi nombre es Juan de la CRUZ", `Mi nombre es ${N}`],
  ["Me llamo ANA DEL RÍO", `Me llamo ${N}`],
  ["Soy María DE LA CRUZ y lidero QA", `Soy ${N} y lidero QA`],
  ["My name is Juan de la CRUZ and I lead QA", `My name is ${N} and I lead QA`],
  ["Soy Ana de los SANTOS, analista", `Soy ${N}, analista`],
  ["María del RÍO | Desarrolladora", `${N} | Desarrolladora`],
  ["Soy Ana López de TI", `Soy ${N} de TI`],
  ["Soy Ana López de AWS", `Soy ${N} de AWS`],
  ["Soy Ana López de SAP", `Soy ${N} de SAP`],
  ["Soy Juan van der Berg", `Soy ${N}`],
  ["Soy Juan van der BERG", `Soy ${N}`],
  ["Me llamo Ana di STEFANO", `Me llamo ${N}`],
  ["Soy Pedro von der Heide, analista", `Soy ${N}, analista`],
  ["Wei Du | Desarrollador", `${N} | Desarrollador`],
  ["Linh Do | Desarrolladora", `${N} | Desarrolladora`],
  ["Soy Wei Du", `Soy ${N}`],
  ["Me llamo Linh Do y programo", `Me llamo ${N} y programo`],
  ["Soy Thanh Van, analista", `Soy ${N}, analista`],
  ["Me llamo Ana López de Sistemas", `Me llamo ${N} de Sistemas`],
  ["Me llamo ANA y programo", `Me llamo ${N} y programo`],
  ["Mi nombre es Ana LÓPEZ", `Mi nombre es ${N}`],

  // Nombre junto a un puesto
  ["Desarrolladora | Ana López", `Desarrolladora | ${N}`],
  ["Ana López | Backend Developer", `${N} | Backend Developer`],
  ["Desarrolladora web | ANA LÓPEZ", `Desarrolladora web | ${N}`],
  ["Desarrolladora - Ana López", `Desarrolladora - ${N}`],
  ["Desarrolladora — Ana López | Madrid", `Desarrolladora — ${N} | Madrid`],
  ["Ana López, desarrolladora", `${N}, desarrolladora`],
  ["Ana López - Desarrolladora", `${N} - Desarrolladora`],
  ["Ana López – Desarrolladora", `${N} – Desarrolladora`],
  ["Ana López — Desarrolladora", `${N} — Desarrolladora`],
  ["Desarrolladora, Ana López", `Desarrolladora, ${N}`],
  ["Desarrolladora web, Ana María López, Madrid", `Desarrolladora web, ${N}, Madrid`],
  ["Ana López, desarrolladora web con cinco años de experiencia", `${N}, desarrolladora web con cinco años de experiencia`],
  ["Ana López, Marketing Manager", `${N}, Marketing Manager`],
  ["Madrid | Desarrolladora, Ana López", `Madrid | Desarrolladora, ${N}`],

  // Contacto
  ["Desarrolladora | ana.lopez @gmail.com", `Desarrolladora | ${C}`],
  ["Desarrolladora | ana.lopez@ gmail.com", `Desarrolladora | ${C}`],
  ["Desarrolladora | ana.lopez @ gmail .com", `Desarrolladora | ${C}`],
  ["Organicé el evento de datos, ana@diseño.mx", `Organicé el evento de datos, ${C}`],
  ["Organicé el evento de datos, josé.pérez@diseño.españa", `Organicé el evento de datos, ${C}`],
  ["Organicé el evento de datos, ñandú@diseño.xn--p1ai", `Organicé el evento de datos, ${C}`],
  ["Organicé el evento de datos, jose\u0301@disen\u0303o.espan\u0303a", `Organicé el evento de datos, ${C}`],
  ["Desarrolladora | josé @ diseño.mx", `Desarrolladora | ${C}`],
  ["Desarrolladora | 612.345.678", `Desarrolladora | ${C}`],
  ["Desarrolladora | 612 345 000", `Desarrolladora | ${C}`],
  ["Desarrolladora | 55.12.34.56.78", `Desarrolladora | ${C}`],
  ["Organicé el evento de datos, llámame al 55 12 03 2021", `Organicé el evento de datos, llámame al ${C}`],
  ["Organicé el evento de datos, llámame al 2024-05-12", `Organicé el evento de datos, llámame al ${C}`],
  ["Organicé el evento de datos, llámame al 12-05-2024", `Organicé el evento de datos, llámame al ${C}`],
  ["Organicé el evento de datos, 12.05.2024 (móvil personal)", `Organicé el evento de datos, ${C} (móvil personal)`],
  ["Organicé el evento de datos, 2024-05-12 (móvil personal)", `Organicé el evento de datos, ${C} (móvil personal)`],
  ["Organicé el evento de datos, 12-05-2024 (personal)", `Organicé el evento de datos, ${C} (personal)`],
  ["Organicé el evento de datos, 15.03.2021", `Organicé el evento de datos, ${C}`],
  ["Organicé el evento de datos, tel: 2024-05-12", `Organicé el evento de datos, tel: ${C}`],
  ["Organicé el evento de datos, tel. 2024-05-12", `Organicé el evento de datos, tel. ${C}`],
  ["Organicé el evento de datos, teléfono: 2024-05-12", `Organicé el evento de datos, teléfono: ${C}`],
  ["Organicé el evento de datos, cel. 2021-2023", `Organicé el evento de datos, cel. ${C}`],
  ["Organicé el evento de datos, móvil: 2024-05-12", `Organicé el evento de datos, móvil: ${C}`],
  ["Organicé el evento de datos. WhatsApp: 2024-05-12", "Organicé el evento de datos."],
  ["Organicé el evento de datos, whatsapp: 2024-05-12", ""],
  ["Mi portafolio es alopez.dev", `Mi portafolio es ${C}`],
  ["Mi web es alopez.com", `Mi web es ${C}`],
  ["Más en alopez.com", `Más en ${C}`],
  ["Portafolio alopez.io", `Portafolio ${C}`],
  ["Desarrolladora | alopez.net", `Desarrolladora | ${C}`],
  ["Desarrolladora, alopez.github.io", `Desarrolladora, ${C}`],
  ["Contacto por Telegram @alopez", `Contacto por Telegram ${C}`],
  ["Telegram @ALopez para hablar", `Telegram ${C} para hablar`],
  ["Mi GitHub es @ALopez", `Mi GitHub es ${C}`],
  ["Desarrolladora | @ALopez", `Desarrolladora | ${C}`],
  ["Desarrolladora | @ana.lopez", `Desarrolladora | ${C}`],

  // Puestos tras «Soy»
  ["Soy QA Automation Engineer", INTACT],
  ["Soy Scrum Master", INTACT],
  ["Soy Backend Developer", INTACT],
  ["Soy DevOps en AWS", INTACT],
  ["Soy Tech Lead de Plataforma", INTACT],
  ["Soy Full Stack Developer de Datos", INTACT],
  ["Soy AWS Certified Solutions Architect", INTACT],
  ["Soy Ingeniera de Software", INTACT],
  ["Soy UX Researcher", INTACT],
  ["Soy Business Intelligence Specialist", INTACT],
  ["Soy Release Manager", INTACT],
  ["Soy SAP Consultant", INTACT],
  ["Soy QA", INTACT],
  ["Soy de Argentina", INTACT],

  // Frases y tecnología corrientes
  ["Lideré QA, Scrum y soporte", INTACT],
  ["Senior Backend Engineer - Python", INTACT],
  ["Desarrolladora, equipo de Datos", INTACT],
  ["Implementé Power BI, Azure DevOps y Jenkins", INTACT],
  ["Trabajé como analista, con Google Cloud y SQL Server", INTACT],
  ["Trabajé como analista, Mercado Libre", INTACT],
  ["Fui tester, Mercado Libre fue el cliente.", INTACT],
  ["Desarrollador | ASP.NET", INTACT],
  ["Migré el backend a Node.js.", INTACT],
  ["Desarrollé APIs en ASP.NET.", INTACT],
  ["Usé socket.io para el chat.", INTACT],
  ["Usé draw.io y socket.io.", INTACT],
  ["Atendí 1.200.000 usuarios.", INTACT],
  ["Gestioné 15.000.000 registros y 150.000.000 eventos.", INTACT],
  ["reduje 30% en 2021-2023", INTACT],
  ["Mantuve el servicio el 2024-05-12.", INTACT],
  ["Mantuve el servicio de 2021-03 - 2023-05.", INTACT],
  ["Desarrollé APIs (2021-03–2023-05).", INTACT],
  ["Lideré el equipo de soporte (2021-2023) 100% remoto.", INTACT],
  ["Lideré el equipo de soporte (2021-2023) 50 usuarios.", INTACT],
  ["Migré 120 servidores (2021-2023).", INTACT],
  ["Procesé 1.200.000 (2021-2023).", INTACT],
  ["Configuré 192.168.100.200 (2021-2023).", INTACT],
  ["Configuré la subred 10.20.30.40 en producción.", INTACT],
  ["Configuré el proxy interno (10.20.30.40).", INTACT],
  ["Desplegué la versión 10.02.03.04 en producción.", INTACT],
  ["Versión v10.0.19041.1234 (2021-2023).", INTACT],
  ["Atendí soporte y contacto 2021-2023.", INTACT],
  ["Soporte directo 2021-2023.", INTACT],
  ["Desarrollé el formulario de contacto en 2021-2023.", INTACT],
  ["Configuré el servidor 10.0.0.1 y el 192.168.100.200.", INTACT],
  ["Publiqué componentes con @angular/core.", INTACT],
  ["Usé @Transactional, @property y reglas @media.", INTACT],
  ["Desarrollé el formulario de contacto en ASP.NET.", INTACT],
];

test("el filtro quita nombre y contacto sin romper el texto corriente", () => {
  const wrong = CASES.flatMap(([text, expected]) => {
    const actual = buildAgentContext(withText(text)).facts[0]?.text ?? "";
    return actual === (expected ?? text) ? [] : [`${text} → ${actual}`];
  });
  assert.deepEqual(wrong, []);
});

test("el puesto se filtra igual y conserva una empresa de una palabra", () => {
  const named = buildAgentContext(withText("Migré los pagos.", "Desarrolladora, Ana López"));
  assert.equal(named.role, `Desarrolladora, ${N}`);
  const company = buildAgentContext(withText("Trabajé con Globant.", "Backend Engineer - Globant"));
  assert.equal(company.role, "Backend Engineer - Globant");
  assert.equal(company.redactedFacts, 0);
});

test("paridad con main en frases técnicas del contexto del agente", () => {
  const mainKeptFragments = [
    "2024-05-12",
    "(2024-05-12)",
    "2021-2023",
    "2019 - 2023",
    "2021-03 - 2023-05",
    "(2021-03–2023-05)",
    "(2021-2023) 100% remoto",
    "(2021-2023) 50 usuarios",
    "120 servidores (2021-2023)",
    "1.200.000 (2021-2023)",
    "1.200.000 registros entre 2021-2023",
    "99.9% SLA (2020-2024)",
    "10.0.0.1",
    "192.168.100.200",
    "192.168.100.200 (2021-2023)",
    "192.168.100.200 (móvil)",
    "192.168.100.200 (tel.)",
    "192.168.100.200 (whatsapp)",
    "10.20.30.40",
    "(10.20.30.40)",
    "versión 10.02.03.04",
    "versión 10.02.03.04 (móvil)",
    "versión 10.02.03.04 (tel.)",
    "versión 10.02.03.04 (whatsapp)",
    "v10.0.19041.1234 (2021-2023)",
    "v10.0.19041.1234 (móvil)",
    "v2.14.300 con 99.9% de disponibilidad",
  ];
  // Frases donde main ya ocultaba la secuencia numérica: no pueden reaparecer.
  const mainRedactedPairs: readonly (readonly [string, string])[] = [
    ["versión 2024.11.20345", `versión ${C}`],
    ["build 10.0.19041.1234", `build ${C}`],
    ["12-05-2024 (personal)", `${C} (personal)`],
    ["15.03.2021", C],
    [", Tel. 55-1234-5678", `, Tel. ${C}`],
    [", Cel. 55 1234 5678", `, Cel. ${C}`],
  ];
  const prefixes = [
    "Mantuve el servicio de facturación",
    "Lideré el equipo de soporte",
    "Atendí soporte y contacto",
    "Desarrollé el formulario de contacto en",
  ];
  const wrong: string[] = [];
  for (const prefix of prefixes) {
    for (const fragment of mainKeptFragments) {
      const line = `${prefix} ${fragment}.`;
      const actual = buildAgentContext(withText(line)).facts[0]?.text ?? "";
      if (actual !== line) {
        wrong.push(`${line} → ${actual}`);
      }
    }
    for (const [fragment, expectedFragment] of mainRedactedPairs) {
      const join = (part: string) =>
        part.startsWith(",") ? `${prefix}${part}` : `${prefix} ${part}.`;
      const line = join(fragment);
      const expected = join(expectedFragment);
      const actual = buildAgentContext(withText(line)).facts[0]?.text ?? "";
      if (actual !== expected) {
        wrong.push(`${line} → ${actual}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});
