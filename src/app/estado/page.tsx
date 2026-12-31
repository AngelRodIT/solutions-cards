import type { Metadata } from "next";
import Link from "next/link";
import {
  describeAmplifyBackendStatus,
  getRuntimeStatus,
} from "@/lib/runtime-status";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Estado técnico",
  description:
    "Estado real de la base ejecutable P0 sin exposición de credenciales ni métricas simuladas.",
};

export default function StatusPage() {
  const runtime = getRuntimeStatus();
  const backendDescription = describeAmplifyBackendStatus(
    runtime.providers.amplifyBackend,
  );

  return (
    <>
      <section className="hero">
        <span className="eyebrow">Diagnóstico seguro · Sin secretos</span>
        <h1>Estado técnico de la base P0</h1>
        <p className="lead">
          Esta vista muestra únicamente estados declarados de la instancia en
          ejecución. Nunca expone claves, contraseñas, cuentas AWS ni variables
          de entorno crudas.
        </p>
        <div className="actions">
          <Link className="button-link" href="/">
            Volver al inicio
          </Link>
          <a className="button-link button-secondary" href="/api/status">
            Ver respuesta JSON (/api/status)
          </a>
        </div>
      </section>

      <section className="section">
        <table className="status-table">
          <thead>
            <tr>
              <th>Servicio / contrato</th>
              <th>Estado</th>
              <th>Detalle</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Aplicación web</strong>
              </td>
              <td>
                <span className="badge badge-available">Operativa</span>
              </td>
              <td>
                Fase <span className="mono">{runtime.phase}</span>. Funciona y
                compila sin claves cloud.
              </td>
            </tr>
            <tr>
              <td>
                <strong>Amplify Gen 3 (backend local)</strong>
              </td>
              <td>
                <span className="badge badge-pending">
                  {runtime.providers.amplifyBackend.kind}
                </span>
              </td>
              <td>{backendDescription}</td>
            </tr>
            <tr>
              <td>
                <strong>Tutor de texto (Bedrock)</strong>
              </td>
              <td>
                <span className="badge badge-pending">No configurado</span>
              </td>
              <td>
                Pendiente para <span className="mono">P4</span>. Sin llamadas
                cloud ni respuestas simuladas presentadas como evaluación real.
              </td>
            </tr>
            <tr>
              <td>
                <strong>Voz y pronunciación (Azure Speech)</strong>
              </td>
              <td>
                <span className="badge badge-standby">En standby</span>
              </td>
              <td>
                No configurado en esta fase.{" "}
                <span className="mono">acousticMetricsAvailable: false</span>{" "}
                (no se simulan puntajes acústicos).
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
