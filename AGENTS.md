# Desarrollo de Solutions-cards

Antes de implementar, lee [el MVP confirmado](docs/preparacion-mvp.md) y [el plan de desarrollo](docs/desarrollo/plan.md). Las decisiones del autor prevalecen sobre las propuestas históricas en `docs/propuestas/`.

El estado del trabajo se gestiona en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1). Antes de desarrollar, elige un issue y verifica sus dependencias. Entrega el cambio por PR enlazado y comprueba `CI gate` antes de integrar. [CONTRIBUTING.md](CONTRIBUTING.md) define los checks y la diferencia entre validación del repositorio y tests de la app.

La coordinación multiagente en T3 sigue [la metodología del proyecto](docs/desarrollo/metodologia.md), incluido su [modo loop](docs/desarrollo/metodologia.md#modo-loop), y el manifiesto declarativo [equipo-t3/equipo.json](equipo-t3/equipo.json). Coordinación no programa. Un coder por issue, en su worktree: `antigravity/gemini-4-neon` por defecto, `claudeAgent/claude-sonnet-5-6` con esfuerzo alto al agotarse la cuota de Antigravity y `claudeAgent/claude-opus-5-6` solo por elección del autor. Todo cambio pasa `CI gate` y revisión independiente de `codex/gpt-6.2-sol` sobre el SHA exacto, de `codex/gpt-6.3-astra` durante el relevo de Antigravity, o de `claudeAgent/claude-sonnet-5-6` en relevo declarado por límite de Codex, y Coordinación lo integra sin confirmación adicional del autor. El loop para ante gasto, cuentas, despliegue, Azure, licencia y alcance; el resto de autorizaciones pasan según las [autorizaciones permanentes](docs/desarrollo/metodologia.md#autorizaciones-permanentes-hasta-el-primer-mvp) hasta el primer MVP; el autor revisa el sistema al terminarlo. No copiar prompts privados ni registros locales de sesiones a Git.

Para módulos, datos y adaptadores, usa [la arquitectura](docs/desarrollo/arquitectura.md). Los contratos son diseño pendiente de implementar, no funciones existentes.

Para la interfaz, parte de [la base de diseño elegida](docs/diseno/README.md). Las alternativas guardadas allí son referencia, no decisiones.

Azure permanece en standby hasta resolver cuenta y reglas del concurso. El [plan de reactivación](docs/desarrollo/plan.md#reactivación-de-la-voz) define la evidencia necesaria. Avanza con el recorrido por texto sin fabricar evaluación oral.

Para inicializar backend, autenticación, datos o despliegue, lee la skill `aws-amplify` instalada. Este proyecto usa Gen 3. Conserva la evidencia de instalación y uso de la skill indicada en el plan.
