import {
  SUPPORT_LEVELS,
  type SupportLevel,
  type SupportLevelId,
} from "../skills.ts";

const SUPPORT_RANK: Readonly<Record<SupportLevelId, number>> = {
  "sin-pistas": 0,
  "palabras-clave": 1,
  "frase-completa": 2,
};

export function isSupportLevelId(value: unknown): value is SupportLevelId {
  return (
    value === "frase-completa" ||
    value === "palabras-clave" ||
    value === "sin-pistas"
  );
}

export function compareSupportLevels(
  a: SupportLevelId,
  b: SupportLevelId,
): number {
  return SUPPORT_RANK[a] - SUPPORT_RANK[b];
}

export function maxSupportLevel(
  a: SupportLevelId,
  b: SupportLevelId,
): SupportLevelId {
  return compareSupportLevels(a, b) >= 0 ? a : b;
}

export function nextReducedSupport(level: SupportLevelId): SupportLevelId {
  switch (level) {
    case "frase-completa":
      return "palabras-clave";
    case "palabras-clave":
      return "sin-pistas";
    case "sin-pistas":
      return "sin-pistas";
    default: {
      const _exhaustive: never = level;
      return _exhaustive;
    }
  }
}

export function getSupportLevelMeta(level: SupportLevelId): SupportLevel {
  switch (level) {
    case "frase-completa":
      return SUPPORT_LEVELS[0];
    case "palabras-clave":
      return SUPPORT_LEVELS[1];
    case "sin-pistas":
      return SUPPORT_LEVELS[2];
    default: {
      const _exhaustive: never = level;
      return _exhaustive;
    }
  }
}

export function getSupportLabel(level: SupportLevelId): string {
  return getSupportLevelMeta(level).label;
}

export function getSupportMeterCount(level: SupportLevelId): 0 | 2 | 3 {
  switch (level) {
    case "frase-completa":
      return 3;
    case "palabras-clave":
      return 2;
    case "sin-pistas":
      return 0;
    default: {
      const _exhaustive: never = level;
      return _exhaustive;
    }
  }
}
