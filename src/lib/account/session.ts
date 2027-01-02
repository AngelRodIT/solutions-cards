// Estado de sesión compartido entre la cabecera y la pantalla /cuenta.
import type { Account } from "./client.ts";

interface StatusPayload {
  readonly providers?: {
    readonly amplifyBackend?: {
      readonly kind?: string;
      readonly hasPublishableKey?: boolean;
    };
  };
}

interface SessionPayload {
  readonly correo?: unknown;
  readonly cuenta?: unknown;
  readonly error?: unknown;
}

export const ACCOUNT_SESSION_CHANNEL = "solutions-cards:account-session";

export function isAmplifyBackendAvailable(payload: unknown): boolean {
  if (typeof payload !== "object" || payload === null) return false;
  const backend = (payload as StatusPayload).providers?.amplifyBackend;
  return (
    (backend?.kind === "local_loopback" || backend?.kind === "remote_https") &&
    backend.hasPublishableKey === true
  );
}

function parseAccount(payload: unknown): Account | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { correo, cuenta } = payload as SessionPayload;
  if (
    typeof correo === "string" &&
    correo.length > 0 &&
    typeof cuenta === "string" &&
    cuenta.length > 0
  ) {
    return { correo, cuenta };
  }
  return null;
}

function sameAccount(a: Account | null, b: Account | null): boolean {
  if (a === b) return true;
  return a !== null && b !== null && a.cuenta === b.cuenta && a.correo === b.correo;
}

export interface AccountSessionStore {
  getSnapshot(): Account | null;
  subscribe(listener: () => void): () => void;
  publish(account: Account | null): void;
  refresh(force?: boolean): Promise<Account | null>;
}

export function createAccountSessionStore(
  send: typeof fetch = (input, init) => fetch(input, init),
  options: { readonly useBroadcastChannel?: boolean } = {},
): AccountSessionStore {
  let current: Account | null = null;
  let generation = 0;
  // null: sin comprobar; false: instalación sin backend; true: backend configurado.
  let backendConfigured: boolean | null = null;
  let inFlight: Promise<Account | null> | null = null;
  let inFlightGeneration = -1;
  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of listeners) listener();
  }

  function setCurrent(next: Account | null): boolean {
    if (sameAccount(current, next)) return false;
    current = next;
    emit();
    return true;
  }

  function broadcastChange() {
    if (!options.useBroadcastChannel || typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel(ACCOUNT_SESSION_CHANNEL);
      channel.postMessage({ type: "session_changed" });
      channel.close();
    } catch {
      // Sin BroadcastChannel: foco y visibilidad vuelven a comprobar la sesión.
    }
  }

  async function detectBackend(): Promise<boolean> {
    if (backendConfigured !== null) return backendConfigured;
    try {
      const response = await send("/api/status", { method: "GET", cache: "no-store" });
      if (!response.ok) return false;
      const available = isAmplifyBackendAvailable(await response.json());
      backendConfigured = available;
      return available;
    } catch {
      return false;
    }
  }

  async function runRefresh(asked: number): Promise<Account | null> {
    const available = await detectBackend();
    if (asked !== generation) return current;
    if (!available) {
      setCurrent(null);
      return null;
    }
    try {
      const response = await send("/api/cuenta/sesion", { method: "GET", cache: "no-store" });
      if (asked !== generation) return current;
      const data = (await response.json()) as SessionPayload;
      if (asked !== generation) return current;
      if (response.ok) {
        const account = parseAccount(data);
        setCurrent(account);
        return account;
      }
      if (data.error === "sin_backend") {
        backendConfigured = false;
        setCurrent(null);
        return null;
      }
      return current;
    } catch {
      return current;
    }
  }

  return {
    getSnapshot() {
      return current;
    },

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    publish(account: Account | null) {
      generation += 1;
      inFlight = null;
      if (account !== null) backendConfigured = true;
      if (setCurrent(account)) broadcastChange();
    },

    refresh(force = false) {
      if (backendConfigured === false) return Promise.resolve(null);
      if (force) {
        generation += 1;
        inFlight = null;
      }
      if (inFlight !== null && inFlightGeneration === generation) return inFlight;
      const asked = generation;
      inFlightGeneration = asked;
      const task = runRefresh(asked).finally(() => {
        if (inFlight === task) inFlight = null;
      });
      inFlight = task;
      return task;
    },
  };
}

export const accountSessionStore = createAccountSessionStore(undefined, {
  useBroadcastChannel: true,
});
