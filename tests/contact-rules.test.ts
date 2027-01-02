import assert from "node:assert/strict";
import { test } from "node:test";
import {
  containsEmail,
  stripContactFragments,
} from "../src/lib/cv/contact-filter.ts";
import { proposeFactsFromCvPagesWithMeta } from "../src/lib/cv/facts.ts";

function propose(line: string) {
  return proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: `Experiencia\n${line}` }],
    "cv.pdf",
  );
}

const USEFUL = "Organicé el evento de datos";

test("una secuencia de 8 a 15 dígitos es un teléfono esté donde esté", () => {
  const numbers = [
    "55 1234 5678",
    "+525512345678",
    "5512345678",
    "12345678",
    "+1 (415) 555-2671",
    "(55) 1234-5678",
    "55.1234.5678",
    "55.1234. 5678",
    "300 555 0199",
    "+34.600.000.123",
    "55 1234 5678",
    "55 1234 5678",
    "55‑1234–5678",
    "５５１２３４５６７８",
    "v5512345678",
    "55 1234 5678 - 55 8765 4321",
  ];
  const shapes = [
    (n: string) => `${USEFUL}, Contacto: ${n}`,
    (n: string) => `${USEFUL}, Tel: ${n}`,
    (n: string) => `${USEFUL}, Cel. ${n}`,
    (n: string) => `${USEFUL}, WhatsApp ${n}`,
    (n: string) => `${USEFUL}, ${n}`,
    (n: string) => `${USEFUL} (${n})`,
    (n: string) => `${USEFUL}. ${n}`,
    (n: string) => `${USEFUL};${n}`,
    (n: string) => `${n} ${USEFUL}`,
  ];
  for (const number of numbers) {
    for (const shape of shapes) {
      const line = shape(number);
      const result = propose(line);
      const kept = result.facts.map((fact) => fact.text).join(" / ");
      const digits = kept.normalize("NFKC").replace(/\D/g, "");
      assert.ok(digits.length < 4, `${JSON.stringify(line)} -> ${kept}`);
      assert.ok(
        result.omittedContacts.length > 0,
        `sin recuperar: ${JSON.stringify(line)}`,
      );
    }
  }
});

test("fechas, años, versiones, IP y miles no son teléfonos", () => {
  for (const fragment of [
    "2021-2023",
    "2019 - 2023",
    "1.200.000 usuarios",
    "1,200,000 usuarios",
    "v2.14.300",
    "v10.0.19041.1234",
    "la versión 2024.11.20345",
    "el build 10.0.19041.1234",
    "10.0.0.1",
    "192.168.100.200",
    "15-03-2021",
    "12-05-2024",
    "2024-05-12",
    "el 15-03-2021",
    "el 12-05-2024",
    "el 2024-05-12",
    "el 2021-03-15 a las 10:30",
    "el 15.03.2021",
    "de 2021-03 - 2023-05",
    "1.200.000 registros entre 2021-2023",
  ]) {
    const line = `Mantuve el servicio de facturación ${fragment}.`;
    assert.equal(stripContactFragments(line).keptText, line, fragment);
    assert.deepEqual(
      propose(line).facts.map((fact) => fact.text),
      [line],
      fragment,
    );
  }
  for (const line of [
    "Desarrollé el formulario de contacto en 2021-2023.",
    "Actualicé el módulo de contacto el 12-05-2024.",
    "Integré la API de WhatsApp en 2021-2023.",
    "Mantuve el servicio de facturación (2021-2023).",
  ]) {
    assert.equal(stripContactFragments(line).keptText, line, line);
    assert.deepEqual(
      propose(line).facts.map((fact) => fact.text),
      [line],
      line,
    );
  }
  // También junto a una dirección web, donde el filtro es más estricto
  for (const fragment of ["192.168.100.200", "1.200.000", "2021-2023"]) {
    const line = `Documenté la red ${fragment} en npmjs.com/demo`;
    assert.equal(propose(line).facts.length, 1, fragment);
  }
});

test("paridad con main en frases técnicas con fechas, periodos, IP, versiones, cifras y porcentajes", () => {
  const technicalFragments = [
    "12-05-2024",
    "2024-05-12",
    "15.03.2021",
    "12 05 2024",
    "(12-05-2024)",
    "(12-05-2024) 24h",
    "12-05-2024 (45% menos)",
    "2021-2023",
    "2019 - 2023",
    "2021-03 - 2023-05",
    "(2021-03–2023-05)",
    "2021-03-2023-05",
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
    "versión 2024.11.20345",
    "build 10.0.19041.1234",
    "v2.14.300 con 99.9% de disponibilidad",
  ];
  const prefixes = [
    "Mantuve el servicio de facturación",
    "Lideré el equipo de soporte",
    "Desarrollé el módulo de soporte y contacto",
  ];
  const mainKept = [
    "Desarrollé APIs (2021-03–2023-05).",
    "Lideré el equipo de soporte (2021-2023) 100% remoto.",
    "Atendí soporte y contacto 2021-2023.",
    "Configuré el proxy interno (10.20.30.40).",
    "Desplegué la versión 10.02.03.04 en producción.",
    "Desarrollé el formulario de contacto en 2021-2023.",
    "Actualicé la app el 12-05-2024 (contacto con clientes).",
    "Soporte directo 2021-2023.",
    ...prefixes.flatMap((prefix) =>
      technicalFragments.map((fragment) => `${prefix} ${fragment}.`),
    ),
  ];
  for (const line of mainKept) {
    assert.equal(stripContactFragments(line).keptText, line, line);
    assert.deepEqual(
      propose(line).facts.map((fact) => fact.text),
      [line],
      line,
    );
  }

  // Frases que main recorta conservando el texto útil: no pueden perder el hecho.
  for (const [line, expected] of [
    [
      "Automaticé las pruebas de regresión, Tel. 55-1234-5678",
      "Automaticé las pruebas de regresión",
    ],
    [
      "Automaticé las pruebas de regresión, Cel. 55 1234 5678",
      "Automaticé las pruebas de regresión",
    ],
  ] as const) {
    assert.equal(stripContactFragments(line).keptText, expected, line);
    assert.deepEqual(
      propose(line).facts.map((fact) => fact.text),
      [expected],
      line,
    );
  }

  // Frases que main ocultaba: ninguna puede reaparecer.
  const mainHidden = [
    `${USEFUL}, Tel: 55-1234-5678`,
    `${USEFUL}, +52 55 1234 5678`,
    `${USEFUL}, ana@example.com`,
    `${USEFUL}, 55 1234 5678`,
    "Desarrollé la app móvil 2021-2023.",
  ];
  for (const line of mainHidden) {
    const result = propose(line);
    assert.deepEqual(result.facts, [], line);
    assert.ok(result.omittedContacts.length > 0, line);
  }
});

test("un teléfono con forma de fecha solo se retira con indicación explícita inmediata", () => {
  const cases = [
    `${USEFUL}, llámame al 55 12 03 2021`,
    `${USEFUL}, llámame al 12-05-2024`,
    `${USEFUL}, llámame al 2024-05-12`,
    `${USEFUL}, llámame al 2021-2023`,
    `${USEFUL}, tel: 12-05-2024`,
    `${USEFUL}, tel. 2024-05-12`,
    `${USEFUL}, teléfono: 12-05-2024`,
    `${USEFUL}, cel. 2021-2023`,
    `${USEFUL}, móvil: 12-05-2024`,
    `${USEFUL}, whatsapp: 2024-05-12`,
    `${USEFUL}, 12-05-2024 (WhatsApp)`,
    `${USEFUL}, 12.05.2024 (móvil personal)`,
    `${USEFUL}, 12.05.2024 (mi móvil personal)`,
  ];
  for (const line of cases) {
    const result = propose(line);
    const kept = result.facts.map((fact) => fact.text).join(" / ");
    const digits = kept.normalize("NFKC").replace(/\D/g, "");
    assert.ok(digits.length < 4, `${JSON.stringify(line)} -> ${kept}`);
    assert.ok(
      result.omittedContacts.length > 0,
      `sin recuperar: ${JSON.stringify(line)}`,
    );
  }
});

test("un correo admite cualquier longitud de dominio", () => {
  for (const address of [
    "ana@ejemplo.photography",
    "ana@ejemplo.international",
    `ana@ejemplo.${"a".repeat(40)}`,
    `ana@${"sub.".repeat(80)}ejemplo.com`,
    "ana@ejemplo.xn--p1ai",
  ]) {
    assert.equal(containsEmail(address), true, address);
    const result = propose(`${USEFUL}. Escribí a ${address}`);
    assert.deepEqual(
      result.facts.map((fact) => fact.text),
      [`${USEFUL}.`],
      address,
    );
  }
});

test("un correo admite letras Unicode en usuario y dominio", () => {
  for (const address of [
    "ana@diseño.mx",
    "ana@sub.diseño.mx",
    "ana@diseño.españa",
    "ana@diseño.café",
    "ana@diseño.xn--p1ai",
    "josé@ejemplo.com",
    "ñandú@diseño.mx",
    "ángel.pérez@diseño.mx",
    "jose\u0301@disen\u0303o.mx",
    "ana@disen\u0303o.espan\u0303a",
    "josé@dis eño.mx",
  ]) {
    assert.equal(containsEmail(address), true, address);
    const inline = propose(`${USEFUL}, ${address}`);
    assert.deepEqual(inline.facts, [], `${USEFUL}, ${address}`);
    assert.ok(inline.omittedContacts.length > 0, address);

    const separate = propose(`${USEFUL}. Escribí a ${address}`);
    assert.deepEqual(
      separate.facts.map((fact) => fact.text),
      [`${USEFUL}.`],
      address,
    );
  }
});
