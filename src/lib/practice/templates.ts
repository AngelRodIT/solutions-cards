import type { SkillSlug } from "../skills.ts";
import type {
  PracticeFact,
  PracticeTemplate,
  TemplateAttributionMode,
  TemplateSegment,
  TurnKind,
} from "./types.ts";

function t(text: string): TemplateSegment {
  return { kind: "text", text };
}

function slot(id: string, labelEs: string): TemplateSegment {
  return { kind: "slot", id, labelEs };
}

function renderTemplateTextEn(segments: readonly TemplateSegment[]): string {
  return segments
    .map((segment) => (segment.kind === "text" ? segment.text : "___"))
    .join("");
}

function makeTemplate(
  attributionMode: TemplateAttributionMode,
  segments: readonly TemplateSegment[],
  connectorKeywordsEn: readonly string[],
): PracticeTemplate {
  return {
    attributionMode,
    textEn: renderTemplateTextEn(segments),
    segments,
    connectorKeywordsEn,
  };
}

/**
 * Determina el sujeto permitido para la plantilla según la atribución confirmada.
 * Si se mezclan hechos propios y del equipo, separa explícitamente «I» y «my team»
 * para no atribuir a la persona lo que corresponde al equipo.
 */
export function resolveTemplateAttributionMode(
  facts: readonly PracticeFact[],
): TemplateAttributionMode {
  if (facts.length === 0) {
    return "individual";
  }

  let hasTeam = false;
  let hasIndividual = false;

  for (const fact of facts) {
    if (fact.attribution === "equipo") {
      hasTeam = true;
    } else {
      hasIndividual = true;
    }
  }

  if (hasTeam && !hasIndividual) {
    return "team";
  }
  if (hasTeam && hasIndividual) {
    return "mixed";
  }
  return "individual";
}

/**
 * Plantillas fijas en inglés escritas a mano para cada habilidad, tipo de turno
 * y atribución. Nunca traducen ni rellenan huecos automáticamente.
 */
export function buildPracticeTemplate(
  skill: SkillSlug,
  turnKind: TurnKind,
  attributionMode: TemplateAttributionMode,
): PracticeTemplate {
  const isTransfer = turnKind === "transferencia";

  if (skill === "presentarse") {
    if (isTransfer) {
      switch (attributionMode) {
        case "individual":
          return makeTemplate(
            "individual",
            [
              t("Recently, I worked on "),
              slot("recent-work", "en qué trabajaste recientemente"),
              t(". My main responsibility was "),
              slot("responsibility", "qué hiciste tú"),
              t(", and it helped "),
              slot("impact", "qué mejora o resultado trajo"),
              t("."),
            ],
            ["Recently, I worked on", "My main responsibility was", "and it helped"],
          );
        case "team":
          return makeTemplate(
            "team",
            [
              t("Recently, my team worked on "),
              slot("team-recent", "en qué trabajó tu equipo"),
              t(". My team handled "),
              slot("team-action", "qué hizo el equipo"),
              t(" so we could "),
              slot("team-outcome", "qué objetivo logró el equipo"),
              t("."),
            ],
            ["Recently, my team worked on", "My team handled", "so we could"],
          );
        case "mixed":
          return makeTemplate(
            "mixed",
            [
              t("Recently, I handled "),
              slot("own-recent", "qué hiciste tú"),
              t(". At the same time, my team "),
              slot("team-recent-result", "qué hizo o logró el equipo"),
              t("."),
            ],
            ["Recently, I handled", "At the same time", "my team"],
          );
        default: {
          const _exhaustive: never = attributionMode;
          return _exhaustive;
        }
      }
    }

    switch (attributionMode) {
      case "individual":
        return makeTemplate(
          "individual",
          [
            t("I work as "),
            slot("role", "tu rol o especialidad"),
            t(". I focus on "),
            slot("focus", "en qué te especializas o qué construyes"),
            t(". Recently, I "),
            slot("recent-action", "qué hiciste"),
            t("."),
          ],
          ["I work as", "I focus on", "Recently, I"],
        );
      case "team":
        return makeTemplate(
          "team",
          [
            t("I work with my team on "),
            slot("team-area", "en qué área o sistema trabaja tu equipo"),
            t(". Together, my team "),
            slot("team-work", "qué hizo el equipo"),
            t(" and achieved "),
            slot("team-result", "qué resultado logró el equipo"),
            t("."),
          ],
          ["with my team", "Together, my team", "and achieved"],
        );
      case "mixed":
        return makeTemplate(
          "mixed",
          [
            t("I work as "),
            slot("role", "tu rol o especialidad"),
            t(". On my side, I "),
            slot("own-action", "qué hiciste tú"),
            t(", while my team "),
            slot("team-action", "qué hizo o logró el equipo"),
            t("."),
          ],
          ["I work as", "On my side, I", "while my team"],
        );
      default: {
        const _exhaustive: never = attributionMode;
        return _exhaustive;
      }
    }
  }

  // explicar-proyecto
  if (isTransfer) {
    switch (attributionMode) {
      case "individual":
        return makeTemplate(
          "individual",
          [
            t("One technical challenge was "),
            slot("challenge", "qué problema o reto había"),
            t(". To address it, I "),
            slot("own-solution", "qué hiciste tú"),
            t(". As a result, "),
            slot("result", "qué cambió o qué resultado lograste"),
            t("."),
          ],
          ["One technical challenge was", "To address it, I", "As a result"],
        );
      case "team":
        return makeTemplate(
          "team",
          [
            t("One technical challenge was "),
            slot("challenge", "qué problema o reto había"),
            t(". To address it, my team "),
            slot("team-solution", "qué hizo el equipo"),
            t(". As a result, my team "),
            slot("team-result", "qué resultado logró el equipo"),
            t("."),
          ],
          ["One technical challenge was", "To address it, my team", "As a result, my team"],
        );
      case "mixed":
        return makeTemplate(
          "mixed",
          [
            t("One technical challenge was "),
            slot("challenge", "qué problema o reto había"),
            t(". I focused on "),
            slot("own-part", "qué hiciste tú"),
            t(", while my team "),
            slot("team-part", "qué hizo o logró el equipo"),
            t("."),
          ],
          ["One technical challenge was", "I focused on", "while my team"],
        );
      default: {
        const _exhaustive: never = attributionMode;
        return _exhaustive;
      }
    }
  }

  switch (attributionMode) {
    case "individual":
      return makeTemplate(
        "individual",
        [
          t("I worked on "),
          slot("project", "qué proyecto o sistema"),
          t(". The problem was "),
          slot("problem", "qué problema había"),
          t(", so I "),
          slot("action", "qué hiciste"),
          t(". As a result, "),
          slot("result", "qué cambió o qué resultado lograste"),
          t("."),
        ],
        ["I worked on", "The problem was", "so I", "As a result"],
      );
    case "team":
      return makeTemplate(
        "team",
        [
          t("My team worked on "),
          slot("project", "qué proyecto o sistema"),
          t(". The problem was "),
          slot("problem", "qué problema había"),
          t(", so my team "),
          slot("team-action", "qué hizo el equipo"),
          t(". As a result, my team "),
          slot("team-result", "qué resultado logró el equipo"),
          t("."),
        ],
        ["My team worked on", "The problem was", "so my team", "As a result, my team"],
      );
    case "mixed":
      return makeTemplate(
        "mixed",
        [
          t("I worked on "),
          slot("project", "qué proyecto o sistema"),
          t(". The problem was "),
          slot("problem", "qué problema había"),
          t(", so I "),
          slot("own-action", "qué hiciste tú"),
          t(". As a result, my team "),
          slot("team-result", "qué logró el equipo"),
          t("."),
        ],
        ["I worked on", "The problem was", "so I", "As a result, my team"],
      );
    default: {
      const _exhaustive: never = attributionMode;
      return _exhaustive;
    }
  }
}

const MAX_EXTRACTED_TECH_TERMS = 8;

/**
 * Frases técnicas multipalabra que pueden aparecer literalmente en los hechos.
 * Se busca coincidencia sin traducir y se devuelve la grafía literal encontrada en el hecho.
 */
const MULTI_WORD_TECH_PATTERNS: readonly RegExp[] = [
  /\bGitHub\s+Actions\b/gi,
  /\bGitLab\s+CI\b/gi,
  /\bReact\s+Native\b/gi,
  /\bGoogle\s+Cloud\b/gi,
  /\bGoogle\s+Drive\b/gi,
  /\bApache\s+Airflow\b/gi,
  /\bApache\s+Spark\b/gi,
  /\bApache\s+Kafka\b/gi,
  /\bSpring\s+Boot\b/gi,
  /\bPower\s+BI\b/gi,
  /\bSQL\s+Server\b/gi,
  /\bNew\s+Relic\b/gi,
  /\bAmazon\s+Bedrock\b/gi,
  /\bAWS\s+Amplify\b/gi,
  /\bAWS\s+Lambda\b/gi,
  /\bAzure\s+Speech\b/gi,
  /\bCI\/CD\b/gi,
];

/**
 * Catálogo de nombres técnicos de una palabra (lenguajes, motores, nubes, herramientas y siglas de TI).
 * Siempre se devuelve la forma literal presente en el hecho; jamás se traduce español al inglés.
 */
const KNOWN_SINGLE_TECH_LOWER = new Set<string>([
  // Lenguajes y runtimes
  "typescript",
  "javascript",
  "python",
  "java",
  "golang",
  "rust",
  "ruby",
  "php",
  "swift",
  "kotlin",
  "scala",
  "elixir",
  "bash",
  "powershell",
  "html",
  "css",
  "sass",
  "scss",
  "sql",
  "graphql",
  "node.js",
  "nodejs",
  "deno",
  "bun",
  ".net",
  "asp.net",
  // Frameworks y librerías
  "react",
  "next.js",
  "nextjs",
  "vue",
  "vue.js",
  "nuxt",
  "angular",
  "svelte",
  "express",
  "nestjs",
  "fastify",
  "django",
  "flask",
  "fastapi",
  "spring",
  "laravel",
  "rails",
  "playwright",
  "cypress",
  "jest",
  "vitest",
  "selenium",
  "storybook",
  "tailwind",
  "redux",
  "prisma",
  "drizzle",
  "sequelize",
  "hibernate",
  "pandas",
  "numpy",
  "pytorch",
  "tensorflow",
  "langchain",
  // Bases de datos y mensajería
  "postgresql",
  "postgres",
  "mysql",
  "mariadb",
  "sqlite",
  "mongodb",
  "redis",
  "dynamodb",
  "cassandra",
  "elasticsearch",
  "opensearch",
  "oracle",
  "snowflake",
  "bigquery",
  "redshift",
  "clickhouse",
  "kafka",
  "rabbitmq",
  "sqs",
  "sns",
  "s3",
  "supabase",
  "firebase",
  // Cloud, infraestructura y observabilidad
  "aws",
  "azure",
  "gcp",
  "terraform",
  "docker",
  "kubernetes",
  "k8s",
  "helm",
  "ansible",
  "pulumi",
  "cloudformation",
  "amplify",
  "lambda",
  "ec2",
  "ecs",
  "eks",
  "rds",
  "cloudfront",
  "cloudwatch",
  "vercel",
  "netlify",
  "cloudflare",
  "nginx",
  "linux",
  "ubuntu",
  "git",
  "github",
  "gitlab",
  "bitbucket",
  "jenkins",
  "circleci",
  "argocd",
  "datadog",
  "grafana",
  "prometheus",
  "sentry",
  "opentelemetry",
  "kibana",
  "splunk",
  "airflow",
  "spark",
  "dbt",
  "tableau",
  "looker",
  // Protocolos, siglas y herramientas técnicas
  "api",
  "apis",
  "rest",
  "grpc",
  "soap",
  "websockets",
  "http",
  "https",
  "jwt",
  "oauth",
  "oauth2",
  "saml",
  "sso",
  "etl",
  "elt",
  "sla",
  "slo",
  "rbac",
  "rls",
  "orm",
  "sdk",
  "cli",
  "crm",
  "erp",
  "qa",
  "sre",
  "devops",
  "mlops",
  "llm",
  "nlp",
  "ocr",
  "pdf",
  "json",
  "yaml",
  "xml",
  "csv",
  "dns",
  "tls",
  "ssl",
  "vpn",
  "vpc",
  "iam",
  "kms",
  "waf",
  "cdn",
  "figma",
  "jira",
  "confluence",
  "postman",
  "swagger",
  "openapi",
  "stripe",
  "twilio",
  "sendgrid",
  "auth0",
  "okta",
  "keycloak",
  "sap",
  "salesforce",
  "hubspot",
  "wordpress",
  "shopify",
  "android",
  "ios",
  "bedrock",
  "c#",
  "c++",
  "f#",
]);

// "Go" solo se reconoce cuando aparece con mayúscula inicial ("Go") para no confundir con el verbo inglés "go"
const CASE_SENSITIVE_TECH = new Set<string>(["Go"]);

// Identificadores técnicos estructurales: extensiones de runtime (.js, .ts, .NET) o CamelCase interno (PostgreSQL, TypeScript, GraphQL, FastAPI)
const STRUCTURAL_DOTTED_TECH_RE =
  /^(?:\.NET|[A-Za-z][A-Za-z0-9-]{1,20}\.(?:js|ts|py|io|NET|rs))$/;
const STRUCTURAL_CAMEL_TECH_RE =
  /^(?:[A-Z][a-z]+[A-Z][A-Za-z0-9]*|[a-z]+[A-Z][A-Za-z0-9]*|[A-Z]{2,}[a-z]+[A-Z][A-Za-z0-9]*)$/;

/**
 * Extrae nombres técnicos literales que aparecen en los hechos confirmados.
 * No traduce ninguna palabra del español al inglés.
 */
export function extractLiteralTechnicalTerms(
  facts: readonly PracticeFact[],
): readonly string[] {
  const results: string[] = [];
  const seenLower = new Set<string>();

  const pushLiteral = (term: string): void => {
    const trimmed = term.trim();
    if (trimmed.length === 0) {
      return;
    }
    const lower = trimmed.toLowerCase();
    if (seenLower.has(lower)) {
      return;
    }
    if (results.length >= MAX_EXTRACTED_TECH_TERMS) {
      return;
    }
    seenLower.add(lower);
    results.push(trimmed);
  };

  for (const fact of facts) {
    const text = fact.text;
    const consumedSpans: Array<{ readonly start: number; readonly end: number }> = [];

    // 1. Coincidencias multipalabra exactas (p. ej. "GitHub Actions", "Power BI", "CI/CD")
    for (const pattern of MULTI_WORD_TECH_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null = pattern.exec(text);
      while (match !== null) {
        const literal = match[0];
        pushLiteral(literal);
        consumedSpans.push({
          start: match.index,
          end: match.index + literal.length,
        });
        match = pattern.exec(text);
      }
    }

    // 2. Tokens individuales (conservando símbolos como C#, C++, Node.js, .NET)
    const tokenRe =
      /(?<![A-Za-z0-9_.+-])(?:\.NET|[A-Za-z][A-Za-z0-9.+#-]{0,30})(?![A-Za-z0-9_+#-])/g;
    let match: RegExpExecArray | null = tokenRe.exec(text);
    while (match !== null) {
      const start = match.index;
      const raw = match[0].replace(/[.,;:!?]+$/g, "");
      const end = start + raw.length;
      match = tokenRe.exec(text);

      if (raw.length === 0) {
        continue;
      }

      const insideMultiWord = consumedSpans.some(
        (span) => start >= span.start && end <= span.end,
      );
      if (insideMultiWord) {
        continue;
      }

      const lower = raw.toLowerCase();
      if (
        KNOWN_SINGLE_TECH_LOWER.has(lower) ||
        CASE_SENSITIVE_TECH.has(raw) ||
        STRUCTURAL_DOTTED_TECH_RE.test(raw) ||
        STRUCTURAL_CAMEL_TECH_RE.test(raw)
      ) {
        pushLiteral(raw);
      }
    }
  }

  return results;
}
