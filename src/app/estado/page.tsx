import type { Metadata } from "next";
import Link from "next/link";
import { ArrowIcon, IllustrationArt } from "@/components/icons";
import { RouteHeading } from "@/components/route-heading";
import {
  describeAmplifyBackendStatus,
  describeCapabilityState,
  getRuntimeStatus,
  type CapabilityState,
} from "@/lib/runtime-status";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Estado técnico",
  description:
    "Estado real de capacidades y proveedores de Solutions-cards sin exposición de credenciales ni métricas acústicas simuladas.",
};

function tagClassForState(state: CapabilityState): string {
  switch (state) {
    case "available":
      return "tag ok";
    case "pending":
      return "tag";
    case "standby":
      return "tag standby";
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

export default function StatusPage() {
  const runtime = getRuntimeStatus();
  const backendDescription = describeAmplifyBackendStatus(
    runtime.providers.amplifyBackend,
  );

  const capabilities: readonly {
    readonly name: string;
    readonly state: CapabilityState;
    readonly phase: string;
    readonly detail: string;
  }[] = [
    {
      name: "Base ejecutable Next.js + TypeScript + Amplify Gen 3 local",
      state: runtime.capabilities.webBase,
      phase: "P0",
      detail: "Aplicación web sin claves cloud y stack local verificable.",
    },
    {
      name: "Recorrido de invitado por texto (dos habilidades)",
      state: runtime.capabilities.guestTextFlow,
      phase: "P1",
      detail:
        "Caso ficticio de Daniela Ríos, hechos confirmables, tres apoyos, revisión de ejemplo y próximo repaso en el navegador.",
    },
    {
      name: "Carga de CV en PDF con texto seleccionable (sin OCR)",
      state: runtime.capabilities.pdfCvImport,
      phase: "P2",
      detail:
        "Lectura en el navegador con pdfjs-dist (worker propio), revisión editable por página, hechos literales con confirmación explícita, vacante/puesto y recorrido sin CV.",
    },
    {
      name: "Persistencia con RLS, cuenta opcional y control de consumo",
      state: runtime.capabilities.rlsPersistenceAndUsage,
      phase: "P3",
      detail: "Pendiente de implementar en P3.",
    },
    {
      name: "Tutor de texto con Amazon Bedrock",
      state: runtime.capabilities.bedrockTextTutor,
      phase: "P4",
      detail:
        "No configurado todavía; en P1 la revisión usa un tutor simulado identificado en pantalla.",
    },
    {
      name: "Voz, pronunciación y entonación (Azure Speech)",
      state: runtime.capabilities.voicePronunciation,
      phase: "Standby",
      detail:
        "No configurado. acousticMetricsAvailable: false; no se simulan indicadores ni progreso oral.",
    },
  ];

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Diagnóstico seguro · Sin secretos</div>
        <RouteHeading>
          Estado técnico <em>actual.</em>
        </RouteHeading>
        <p className="lead">
          Estados declarados de la instancia en ejecución (fase{" "}
          <span className="mono">{runtime.phase}</span>). Nunca expone claves,
          cuentas ni variables de entorno crudas.
        </p>

        <div className="actions">
          <Link className="primary" href="/">
            Volver al inicio <ArrowIcon />
          </Link>
          <a className="link" href="/api/status">
            Ver JSON (/api/status)
          </a>
        </div>

        <IllustrationArt kind="facts" />
      </section>

      <section className="sheet" aria-label="Tabla de capacidades y servicios">
        <div className="stack">
          <h2>Capacidades</h2>
          <div className="table-scroll">
            <table className="status-table">
              <thead>
                <tr>
                  <th>Componente</th>
                  <th>Estado</th>
                  <th>Fase</th>
                  <th>Alcance</th>
                </tr>
              </thead>
              <tbody>
                {capabilities.map((item) => (
                  <tr key={item.name}>
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td>
                      <span className={tagClassForState(item.state)}>
                        {describeCapabilityState(item.state)}
                      </span>
                    </td>
                    <td className="mono">{item.phase}</td>
                    <td>{item.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rule stack">
            <h2>Proveedores</h2>
            <div className="note">
              <strong>Amplify Gen 3 (backend)</strong>
              <p className="small">
                Estado: <span className="mono">{runtime.providers.amplifyBackend.kind}</span>.{" "}
                {backendDescription}
              </p>
            </div>
            <div className="note">
              <strong>Tutor de texto (Bedrock)</strong>
              <p className="small">
                Estado: <span className="mono">{runtime.providers.textTutor.kind}</span>{" "}
                (planificado para {runtime.providers.textTutor.plannedPhase}).
              </p>
            </div>
            <div className="note">
              <strong>Voz y pronunciación (Azure Speech)</strong>
              <p className="small">
                Estado: <span className="mono">{runtime.providers.voice.kind}</span> ·{" "}
                <span className="mono">acousticMetricsAvailable: false</span>.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
