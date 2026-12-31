import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SUPPORT_LEVELS, V1_SKILLS, findSkillBySlug } from "@/lib/skills";

interface SkillPageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

export function generateStaticParams(): Array<{ slug: string }> {
  return V1_SKILLS.map((skill) => ({ slug: skill.slug }));
}

export async function generateMetadata({
  params,
}: SkillPageProps): Promise<Metadata> {
  const { slug } = await params;
  const skill = findSkillBySlug(slug);
  if (skill === undefined) {
    return { title: "Habilidad no encontrada" };
  }
  return {
    title: skill.title,
    description: skill.shortSummary,
  };
}

export default async function SkillPage({ params }: SkillPageProps) {
  const { slug } = await params;
  const skill = findSkillBySlug(slug);

  if (skill === undefined) {
    notFound();
  }

  return (
    <>
      <section className="hero">
        <span className="eyebrow">Habilidad v1 · Pendiente de implementación</span>
        <h1>{skill.title}</h1>
        <p className="lead">{skill.shortSummary}</p>

        <div className="notice" role="status">
          <strong>Aún no interactiva en P0:</strong> esta ruta confirma la
          estructura de navegación de la habilidad. La práctica de invitado por
          texto, la importación de CV en PDF, la revisión del tutor y la voz no
          están activas todavía.
        </div>

        <div className="actions">
          <Link className="button-link" href="/">
            Volver al inicio
          </Link>
          <Link className="button-link button-secondary" href="/estado">
            Revisar estado técnico
          </Link>
        </div>
      </section>

      <section className="section grid-2">
        <article className="card">
          <h2>Objetivo de práctica</h2>
          <p>{skill.focus}</p>
          <p className="card-meta">{skill.expectedOutput}</p>
        </article>

        <article className="card">
          <h2>Dependencias pendientes</h2>
          <p>
            <strong>Planificado para:</strong> {skill.plannedPhase}.
          </p>
          <p className="card-meta">
            Los hechos personales deberán ser revisados y confirmados por la
            persona usuaria antes de redactar respuestas. La evaluación de voz
            seguirá ausente hasta salir de standby con evidencia verificada.
          </p>
        </article>
      </section>

      <section className="section" aria-labelledby="niveles-apoyo">
        <h2 id="niveles-apoyo">Niveles de apoyo previstos</h2>
        <div className="grid-3">
          {SUPPORT_LEVELS.map((level) => (
            <div className="card-muted" key={level.id}>
              <h3>{level.label}</h3>
              <p className="card-meta">{level.description}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
