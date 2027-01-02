export type FaultType =
  | "gramatica"
  | "vocabulario"
  | "claridad"
  | "pronunciacion";

export type SummaryOrigin = "pegado" | "ejemplo";

export interface AgentFault {
  /** Estable por contenido: el mismo fallo pegado otra vez tiene el mismo id. */
  readonly id: string;
  readonly type: FaultType;
  readonly said: string;
  readonly better: string;
  readonly reason: string;
  readonly missed?: string;
}

/** Fallo elegido por la persona para guardar y repasar por escrito. */
export interface ChosenFault extends AgentFault {
  readonly origin: SummaryOrigin;
  /** Hecho confirmado que coincide con «FALTÓ», si lo hay. */
  readonly factId?: string;
}

export type FieldName = "DIJE" | "MEJOR" | "POR QUÉ" | "TIPO" | "FALTÓ";

export type DiscardProblem =
  | { readonly kind: "missing"; readonly fields: readonly FieldName[] }
  | { readonly kind: "unknown_type" }
  | { readonly kind: "too_long"; readonly fields: readonly FieldName[] };

export interface DiscardedFault {
  /** Posición del bloque en el resumen pegado, empezando en 1. */
  readonly position: number;
  readonly problem: DiscardProblem;
}

export type ParseError =
  | "empty"
  | "too_long"
  | "template"
  | "missing_header"
  | "no_faults";

export type ParseResult =
  | {
      readonly ok: true;
      readonly faults: readonly AgentFault[];
      readonly discarded: readonly DiscardedFault[];
      readonly duplicates: number;
      readonly overLimit: number;
    }
  | {
      readonly ok: false;
      readonly error: ParseError;
      readonly missing: readonly string[];
      readonly discarded: readonly DiscardedFault[];
    };
