import type { PracticeTemplate } from "@/lib/practice";

/** Armazón en inglés con sus huecos nombrados en español. */
export function TemplateLine({
  template,
}: {
  readonly template: PracticeTemplate;
}) {
  return (
    <p className="template-line" lang="en">
      {template.segments.map((segment, index) =>
        segment.kind === "text" ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <span className="slot" lang="es" key={index}>
            <span className="sr-only">hueco: </span>
            {segment.labelEs}
          </span>
        ),
      )}
    </p>
  );
}
