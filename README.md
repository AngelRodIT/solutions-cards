<img src="assets/icon.svg" width="64" height="64" alt="">

# Solutions-cards

[![CI](https://github.com/AngelRodIT/solutions-cards/actions/workflows/ci.yml/badge.svg)](https://github.com/AngelRodIT/solutions-cards/actions/workflows/ci.yml)

Created in [T3 Code](https://t3.codes).

El proyecto prepara un entrenador de inglés para personas de TI, adaptado a una vacante y a su experiencia.

El MVP incluye carga de CV en PDF con texto seleccionable y práctica de dos habilidades: presentarse y explicar un proyecto. La pronunciación y entonación se trabajan con frases guiadas; las respuestas libres reciben análisis de contenido e inglés.

Se podrá probar el recorrido completo sin registro mediante una sesión de invitado con voz real y límites de consumo. El registro será opcional para conservar el historial.

Estado: MVP definido y desarrollo preparado para AWS Amplify Your Ideas. La aplicación todavía no está implementada. Azure está en standby hasta aprobar la cuenta y aclarar su uso en el concurso. El trabajo activo puede avanzar con PDF, práctica escrita, datos, invitados, tutor de texto y repaso.

- [Contexto y estado real del entorno](docs/contexto-proyecto.md).
- [Handoff para elaborar propuestas y preguntas](docs/handoff-propuestas.md).
- [Preparación del MVP y decisiones pendientes](docs/preparacion-mvp.md).
- [Verificación de acceso para jueces](docs/verificacion-acceso-jueces.md).
- [Plan de desarrollo y tareas con criterios de aceptación](docs/desarrollo/plan.md).
- [Arquitectura, módulos y contratos](docs/desarrollo/arquitectura.md).
- [Metodología multiagente en T3](docs/desarrollo/metodologia.md) y [manifiesto declarativo del equipo](equipo-t3/equipo.json).
- [Plan y seguimiento en GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1).
- [Contribución y checks en GitHub Actions](CONTRIBUTING.md).

El alcance principal está confirmado y el repositorio es público. El estado de trabajo se mantiene en GitHub Issues y cada cambio de desarrollo se valida en GitHub Actions mediante PR. Quedan decisiones de integración y validación, especialmente el proveedor de voz y la licencia OSI antes de la entrega.

Para iniciar el desarrollo, leer el plan y `AGENTS.md`. La configuración de Node está en `mise.toml`. Los checks actuales del repositorio se ejecutan según `CONTRIBUTING.md`. Todavía no existen comandos de arranque ni tests de la aplicación.
