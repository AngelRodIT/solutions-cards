// Peticiones de la pantalla de cuenta al servidor de la app.
import type { SavedHistory } from "./history.ts";

export interface Account {
  readonly correo: string;
  readonly cuenta: string;
}

export interface SavedItem {
  readonly actualizadoEn: string;
  readonly caso: string;
  // null: lo guardado no se puede leer.
  readonly historial: SavedHistory | null;
}

export interface ApiData {
  readonly error?: string;
  readonly correo?: string | null;
  readonly cuenta?: string | null;
  readonly version?: string;
  readonly preparaciones?: readonly SavedItem[];
  readonly correoEnviado?: boolean;
}

export interface Answer {
  readonly ok: boolean;
  readonly data: ApiData;
}

/**
 * Toda respuesta pertenece a la generación de sesión que la pidió. Si la sesión cambió
 * mientras tanto, `request` devuelve null y quien llama no toca nada, tampoco los avisos.
 */
export function createAccountClient(send: typeof fetch = (input, init) => fetch(input, init)) {
  let generation = 0;
  return {
    generation(): number {
      return generation;
    },

    /** Se llama cada vez que cambia la cuenta de la pantalla, o está por cambiar. */
    newSession(): void {
      generation += 1;
    },

    async request(
      path: string,
      method = "GET",
      body?: unknown,
      account?: Account,
    ): Promise<Answer | null> {
      const asked = generation;
      let result: Answer;
      try {
        const headers: Record<string, string> = {};
        if (body !== undefined) headers["content-type"] = "application/json";
        // La cuenta que está a la vista: el servidor rechaza si la sesión ya es otra.
        if (account) headers["x-cuenta-vista"] = account.cuenta;
        const answer = await send(`/api/cuenta/${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        result = { ok: answer.ok, data: (await answer.json()) as ApiData };
      } catch {
        result = { ok: false, data: { error: "servicio_no_disponible" } };
      }
      return asked === generation ? result : null;
    },
  };
}
