import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SkillEntryRedirect } from "@/components/skill-entry-redirect";
import { V1_SKILLS, findSkillBySlug } from "@/lib/skills";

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
    <SkillEntryRedirect
      slug={skill.slug}
      title={skill.title}
      summary={skill.shortSummary}
    />
  );
}
