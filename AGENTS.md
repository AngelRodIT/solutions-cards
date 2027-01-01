# Desarrollo de Solutions-cards

Antes de implementar, lee [el MVP confirmado](docs/preparacion-mvp.md) y [el plan de desarrollo](docs/desarrollo/plan.md). Las decisiones del autor prevalecen sobre las propuestas históricas en `docs/propuestas/`.

El estado del trabajo se gestiona en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1). Antes de desarrollar, elige un issue y verifica sus dependencias. Entrega el cambio por PR enlazado y comprueba `CI gate` antes de integrar. [CONTRIBUTING.md](CONTRIBUTING.md) define los checks y la diferencia entre validación del repositorio y tests de la app.

La coordinación multiagente en T3 se rige por [la metodología del proyecto](docs/desarrollo/metodologia.md) y el manifiesto declarativo [equipo-t3/equipo.json](equipo-t3/equipo.json): Coordinación con Sonnet 5.5 sin programar, máximo dos especialistas activos, un editor por archivo y un coder por issue (`antigravity/gemini-4-neon` con `thought_level` `high`/`medium` o `claudeAgent/claude-opus-5-6` con `effort` explícito). Todo cambio pasa por revisión independiente sobre el SHA exacto (máximo dos rondas) y Coordinación realiza el merge cuando Sol aprueba el SHA actual y pasa `CI gate`, sin confirmación adicional del autor. No copiar prompts privados ni registros locales de sesiones a Git.

Para módulos, datos y adaptadores, usa [la arquitectura](docs/desarrollo/arquitectura.md). Los contratos son diseño pendiente de implementar, no funciones existentes.

Para la interfaz, parte de [la base de diseño elegida](docs/diseno/README.md). Las alternativas guardadas allí son referencia, no decisiones.

Azure permanece en standby hasta resolver cuenta y reglas del concurso. El [plan de reactivación](docs/desarrollo/plan.md#reactivación-de-la-voz) define la evidencia necesaria. Avanza con el recorrido por texto sin fabricar evaluación oral.

Para inicializar backend, autenticación, datos o despliegue, lee la skill `aws-amplify` instalada. Este proyecto usa Gen 3. Conserva la evidencia de instalación y uso de la skill indicada en el plan.
