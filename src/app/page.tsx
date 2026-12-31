import Link from "next/link";
import { SUPPORT_LEVELS, V1_SKILLS } from "@/lib/skills";
import {
  describeCapabilityState,
  getRuntimeStatus,
  type CapabilityState,
} from "@/lib/runtime-status";

interface CapabilityRow {
  readonly name: string;
  readonly state: CapabilityState;
  readonly phase: string;
  readonly detail: string;
}

function badgeClassForState(state: CapabilityState): string {
  switch (state) {
    case "available":
      return "badge badge-available";
    case "pending":
      return "badge badge-pending";
    case "standby":
      return "badge badge-standby";
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

export default function HomePage() {
  const runtime = getRuntimeStatus();

  const rows: readonly CapabilityRow[] = [
    {
      name: "Base ejecutable Next.js + TypeScript + Amplify Gen 3 local",
      state: runtime.capabilities.webBase,
      phase: "P0",
      detail:
        "Arranque local, rutas iniciales, build sin claves cloud y stack local verificable con Docker.",
    },
    {
      name: "Sesión de invitado y recorrido guiado por texto",
      state: runtime.capabilities.guestTextFlow,
      phase: "P1",
      detail:
        "Todavía no está implementado el flujo interactivo ni el botón «Probar sin cuenta» operativo.",
    },
    {
      name: "Carga de CV en PDF con texto seleccionable (sin OCR)",
      state: runtime.capabilities.pdfCvImport,
      phase: "P2",
      detail:
        "Aún no hay carga ni extracción de archivos PDF ni confirmación de hechos personales.",
    },
    {
      name: "Persistencia con RLS, cuenta opcional y control de consumo",
      state: runtime.capabilities.rlsPersistenceAndUsage,
      phase: "P3",
      detail:
        "No existen tablas de dominio, registro ni inicio de sesión todavía; las migraciones se añadirán en P3.",
    },
    {
      name: "Tutor de texto con Amazon Bedrock",
      state: runtime.capabilities.bedrockTextTutor,
      phase: "P4",
      detail:
        "No configurado en esta base; no se realizan llamadas pagadas ni evaluación automática.",
    },
    {
      name: "Voz, pronunciación y entonación en frases guiadas",
      state: runtime.capabilities.voicePronunciation,
      phase: "Reactivación de voz",
      detail:
        "Azure Speech permanece no configurado en esta base. No hay micrófono, llamadas Azure ni métricas acústicas simuladas.",
    },
  ];

  return (
    <>
      <section className="hero">
        <span className="eyebrow">Fase P0 · Base ejecutable inicial</span>
        <h1>Entrenador de inglés laboral para personas de TI</h1>
        <p className="lead">
          Solutions-cards está diseñado para ayudar a personas de TI que hablan
          español a explicar su experiencia real en inglés para una oportunidad
          laboral, trabajando dos habilidades iniciales:{" "}
          <strong>presentarse</strong> y <strong>explicar un proyecto</strong>.
        </p>

        <div className="notice" role="status">
          <strong>Estado honesto de esta entrega:</strong> esta primera base
          establece la aplicación Next.js/TypeScript y la configuración local de
          Amplify Gen 3. Todavía <strong>no están implementados</strong> la
          carga de CV en PDF, el inicio de sesión, el recorrido interactivo, el
          tutor en Bedrock ni la evaluación de voz.
        </div>

        <div className="actions">
          <Link className="button-link" href="/estado">
            Ver estado técnico
          </Link>
          <a className="button-link button-secondary" href="/api/status">
            Consultar /api/status (JSON)
          </a>
        </div>
      </section>

      <section className="section" aria-labelledby="habilidades-heading">
        <h2 id="habilidades-heading">Habilidades confirmadas para v1</h2>
        <p className="card-meta">
          El MVP confirmado concentra ambas habilidades sobre el mismo motor de
          práctica. En esta fase se documenta su alcance y navegación base.
        </p>
        <div className="grid-2">
          {V1_SKILLS.map((skill) => (
            <article className="card" key={skill.slug}>
              <span className="badge badge-pending">
                Pendiente · {skill.plannedPhase}
              </span>
              <h3>{skill.title}</h3>
              <p>{skill.shortSummary}</p>
              <p className="card-meta">{skill.focus}</p>
              <div className="actions">
                <Link
                  className="button-link button-secondary"
                  href={`/habilidades/${skill.slug}`}
                >
                  Ver alcance de «{skill.title}»
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="apoyos-heading">
        <h2 id="apoyos-heading">Tres estados de apoyo previstos</h2>
        <p className="card-meta">
          La práctica reducirá la ayuda de forma progresiva registrando siempre
          el mayor apoyo visible en cada intento, sin asignar niveles oficiales
          de idioma.
        </p>
        <div className="grid-3">
          {SUPPORT_LEVELS.map((level) => (
            <div className="card-muted" key={level.id}>
              <h3>{level.label}</h3>
              <p className="card-meta">{level.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="estado-heading">
        <h2 id="estado-heading">Estado actual por componente</h2>
        <table className="status-table">
          <thead>
            <tr>
              <th>Componente</th>
              <th>Estado</th>
              <th>Fase</th>
              <th>Alcance real</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <td>
                  <strong>{row.name}</strong>
                </td>
                <td>
                  <span className={badgeClassForState(row.state)}>
                    {describeCapabilityState(row.state)}
                  </span>
                </td>
                <td className="mono">{row.phase}</td>
                <td>{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
