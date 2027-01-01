<img src="assets/icon.svg" width="64" height="64" alt="">

# Solutions-cards

[![CI](https://github.com/AngelRodIT/solutions-cards/actions/workflows/ci.yml/badge.svg)](https://github.com/AngelRodIT/solutions-cards/actions/workflows/ci.yml)

Created in [T3 Code](https://t3.codes).

El proyecto construye un entrenador de inglés para personas de TI que hablan español, adaptado a una vacante y a su experiencia real.

El MVP confirmado incluye carga de CV en PDF con texto seleccionable y práctica de dos habilidades: presentarse y explicar un proyecto. La pronunciación y entonación se trabajarán con frases guiadas; las respuestas libres recibirán análisis de contenido e inglés.

El recorrido evaluable final funcionará sin registro mediante una sesión de invitado con límites de consumo, y el registro será opcional para conservar el historial.

## Estado actual (P5 parcial, sobre P2)

Recorrido de invitado por texto con importación local de CV en PDF implementado sobre Next.js 16, TypeScript, Node 24 y AWS Amplify Gen 3 local: acceso «Probar sin cuenta» hacia la carga de CV en PDF con texto seleccionable (leído en el navegador con `pdfjs-dist`, sin subir ni guardar el archivo, sin OCR y con límites provisionales de 5 MiB y 10 páginas), revisión editable por página, detección de archivos inválidos/dañados/protegidos/escaneados/fuera de límites, entrada de vacante o puesto, alternativa sin CV con tres preguntas guiadas en español, propuesta literal de hechos con procedencia y confirmación explícita (sin confirmación automática y aclarando colaboración), caso ficticio de Daniela Ríos disponible por separado como ejemplo, las dos habilidades de v1 con reintento con menos ayuda y una pregunta nueva de intención distinta, tres apoyos con registro de la mayor ayuda vista (con hechos propios, una plantilla fija en inglés con huecos en español, sus conectores y los nombres técnicos literales; no se redacta ni se traduce), aviso antes de abandonar un ciclo a medias, señal de intentos hechos con otra versión de los hechos, escritura coordinada entre pestañas, tutor simulado identificado («Revisión de ejemplo, sin evaluación automática»), persistencia versionada v2 en navegador con migración desde v1 y borrado completo. Esta entrega **no es el MVP completo**: siguen pendientes las tablas con RLS y control de consumo (P3), el tutor en Bedrock (P4) y el calendario completo de repasos de 1, 3 y 7 días (#10). La voz con Azure Speech permanece en standby y no se muestran indicadores ni progreso oral.

## Arranque y comprobaciones locales

Requisitos: Node `24.24.0` ([mise.toml](mise.toml)), `npm`, AWS CLI v2 con `aws amplifygen3` y Docker para el backend local. Ver la guía detallada en [arranque local y trazabilidad](docs/desarrollo/arranque-local.md).

```bash
npm ci
npm run lint
npm run typecheck
npm run test:ci
npm run build
node scripts/check-repository.mjs
```

Para iniciar el backend local de Amplify Gen 3 y el servidor de desarrollo Next.js:

```bash
mise exec -- aws amplifygen3 local run
# en otra terminal para comprobar o detener:
aws amplifygen3 local status
aws amplifygen3 local stop
```

También se puede arrancar solo la aplicación web sin claves cloud mediante `npm run dev` (o `npm run start` tras `npm run build`).

## Documentación del proyecto

- [Arranque local, comandos y resumen de uso de la skill](docs/desarrollo/arranque-local.md).
- [Contexto y estado real del entorno](docs/contexto-proyecto.md).
- [Handoff para elaborar propuestas y preguntas](docs/handoff-propuestas.md).
- [Preparación del MVP y decisiones pendientes](docs/preparacion-mvp.md).
- [Verificación de acceso para jueces](docs/verificacion-acceso-jueces.md).
- [Plan de desarrollo y tareas con criterios de aceptación](docs/desarrollo/plan.md).
- [Arquitectura, módulos y contratos](docs/desarrollo/arquitectura.md).
- [Diseño de la interfaz: base elegida y alternativas](docs/diseno/README.md).
- [Metodología multiagente en T3](docs/desarrollo/metodologia.md) y [manifiesto declarativo del equipo](equipo-t3/equipo.json).
- [Plan y seguimiento en GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1).
- [Contribución y checks en GitHub Actions](CONTRIBUTING.md).

El alcance principal está confirmado y el repositorio es público. El estado de trabajo se mantiene en GitHub Issues y cada cambio de desarrollo se valida en GitHub Actions mediante PR. Quedan decisiones de integración y validación, especialmente el recurso y elegibilidad de voz y la licencia OSI antes de la entrega.
