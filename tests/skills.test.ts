import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SUPPORT_LEVELS,
  V1_SKILLS,
  findSkillBySlug,
} from "../src/lib/skills.ts";

test("resuelve exactamente las dos habilidades confirmadas para v1 con recorrido escrito disponible", () => {
  assert.equal(V1_SKILLS.length, 2);

  const presentarse = findSkillBySlug("presentarse");
  const explicarProyecto = findSkillBySlug("explicar-proyecto");

  assert.ok(presentarse);
  assert.ok(explicarProyecto);
  assert.equal(presentarse.implementationStatus, "written-available");
  assert.equal(explicarProyecto.implementationStatus, "written-available");
});

test("rechaza slugs fuera de v1 o inválidos devolviendo undefined", () => {
  assert.equal(findSkillBySlug("justificar-decisiones"), undefined);
  assert.equal(findSkillBySlug(""), undefined);
  assert.equal(findSkillBySlug("../estado"), undefined);
});

test("conserva los tres estados de apoyo confirmados en orden descendente de ayuda", () => {
  assert.deepEqual(
    SUPPORT_LEVELS.map((level) => level.id),
    ["frase-completa", "palabras-clave", "sin-pistas"],
  );
});
