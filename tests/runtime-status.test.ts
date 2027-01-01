import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createStatusResponse,
  describeAmplifyBackendStatus,
  getRuntimeStatus,
  inspectAmplifyBackendEnv,
} from "../src/lib/runtime-status.ts";

test("arranca en estado ok con recorrido de texto disponible y sin claves cloud", () => {
  const status = getRuntimeStatus({ env: {} });

  assert.equal(status.status, "ok");
  assert.equal(status.phase, "p1-guest-text");
  assert.equal(status.cloudKeysRequired, false);
  assert.equal(status.capabilities.webBase, "available");
  assert.equal(status.capabilities.guestTextFlow, "available");
  assert.equal(status.capabilities.pdfCvImport, "pending");
  assert.equal(status.capabilities.rlsPersistenceAndUsage, "pending");
  assert.equal(status.capabilities.bedrockTextTutor, "pending");
  assert.equal(status.capabilities.voicePronunciation, "standby");
  assert.deepEqual(status.providers.amplifyBackend, { kind: "unconfigured" });
  assert.equal(status.providers.textTutor.kind, "not_configured");
  assert.equal(status.providers.textTutor.configured, false);
  assert.equal(status.providers.voice.kind, "standby");
  assert.equal(status.providers.voice.configured, false);
  assert.equal(status.providers.voice.acousticMetricsAvailable, false);
});

test("clasifica endpoints locales loopback, HTTPS remotos y configuraciones inválidas sin lanzar errores", () => {
  assert.deepEqual(
    inspectAmplifyBackendEnv({
      AMPLIFY_BACKEND_URL: "http://localhost:3001",
      AMPLIFY_BACKEND_PUBLISHABLE_KEY: "hpk_v1.local",
    }),
    { kind: "local_loopback", hasPublishableKey: true },
  );

  assert.deepEqual(
    inspectAmplifyBackendEnv({
      AMPLIFY_BACKEND_URL: "http://127.0.0.1:3001",
    }),
    { kind: "local_loopback", hasPublishableKey: false },
  );

  assert.deepEqual(
    inspectAmplifyBackendEnv({
      AMPLIFY_BACKEND_URL: "https://backend.example.com",
      AMPLIFY_BACKEND_PUBLISHABLE_KEY: "jwt-placeholder",
    }),
    { kind: "remote_https", hasPublishableKey: true },
  );

  assert.deepEqual(
    inspectAmplifyBackendEnv({
      AMPLIFY_BACKEND_URL: "http://backend.example.com",
    }),
    { kind: "invalid_configuration", reason: "insecure_non_loopback_http" },
  );

  assert.deepEqual(
    inspectAmplifyBackendEnv({
      AMPLIFY_BACKEND_URL: "not-a-valid-url",
    }),
    { kind: "invalid_configuration", reason: "invalid_url" },
  );
});

test("nunca filtra secretos, URLs crudas ni datos de cuenta en el estado serializado", () => {
  const secretSamples = {
    AMPLIFY_BACKEND_URL: "https://secret-host-123456789012.example.internal/db",
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: "hpk_secret_do_not_leak_999",
    AWS_ACCESS_KEY_ID: "placeholder-aws-access-key-id",
    AWS_SECRET_ACCESS_KEY: "placeholder-aws-secret-access-key",
    AWS_ACCOUNT_ID: "123456789012",
    AZURE_SPEECH_KEY: "azure-speech-secret-key-xyz",
    AZURE_SPEECH_REGION: "eastus",
    DATABASE_URL: "postgresql://admin:supersecret@localhost:5432/amplify",
  };

  const status = getRuntimeStatus({ env: secretSamples });
  const serialized = JSON.stringify(status);
  const backendText = describeAmplifyBackendStatus(
    status.providers.amplifyBackend,
  );

  for (const secretValue of Object.values(secretSamples)) {
    assert.equal(
      serialized.includes(secretValue),
      false,
      `El estado serializado no debe contener el valor sensible ${secretValue}`,
    );
    assert.equal(
      backendText.includes(secretValue),
      false,
      `La descripción textual no debe contener el valor sensible ${secretValue}`,
    );
  }
});

test("mantiene voz en standby sin métricas acústicas incluso si existen variables Azure en el entorno", () => {
  const status = getRuntimeStatus({
    env: {
      AZURE_SPEECH_KEY: "unused-in-p1",
      AZURE_SPEECH_REGION: "eastus",
    },
  });

  assert.deepEqual(status.providers.voice, {
    kind: "standby",
    configured: false,
    acousticMetricsAvailable: false,
    plannedProvider: "azure-speech",
  });
  assert.equal("pronunciationScore" in status.providers.voice, false);
  assert.equal("intonationScore" in status.providers.voice, false);
  assert.equal(status.capabilities.voicePronunciation, "standby");
});

test("createStatusResponse devuelve HTTP 200 JSON sin caché y sin secretos", async () => {
  const response = createStatusResponse({
    env: {
      AMPLIFY_BACKEND_URL: "http://localhost:3001",
      AMPLIFY_BACKEND_PUBLISHABLE_KEY: "hpk_v1.local",
      AWS_SECRET_ACCESS_KEY: "must-not-appear",
    },
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);

  const rawBody = await response.text();
  assert.equal(rawBody.includes("must-not-appear"), false);
  assert.equal(rawBody.includes("hpk_v1.local"), false);

  const parsed: unknown = JSON.parse(rawBody);
  assert.equal(typeof parsed, "object");
  assert.notEqual(parsed, null);
});
