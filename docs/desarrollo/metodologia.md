# Metodología multiagente en T3 para Solutions-cards

Adaptación operativa de la metodología multiagente del autor para Solutions-cards. Complementa [el MVP confirmado](../preparacion-mvp.md), [el plan de desarrollo](plan.md) y [las reglas de contribución](../../CONTRIBUTING.md). El estado del backlog sigue gestionándose únicamente en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1).

Esta guía y el manifiesto [equipo-t3/equipo.json](../../equipo-t3/equipo.json) son **declarativos**: guardar el manifiesto no crea sesiones en T3, no activa revisores ni instala servicios o temporizadores.

## Roles bajo demanda y concurrencia

El equipo contempla seis roles disponibles bajo demanda:

| Rol | ID | Perfil declarado | Estado | Alcance |
| --- | --- | --- | --- | --- |
| Coordinación | `coordinacion` | `claudeAgent/claude-sonnet-5-5` (`effort: "low"`) | Declarado | Planifica, redacta handoffs, verifica dependencias y coordina delegados. No programa. |
| Desarrollo | `desarrollo` | `antigravity/gemini-4-neon` (`thought_level: "high"` o `"medium"`) o `claudeAgent/claude-opus-5-6` (`effort` explícito por encargo) | Catálogo T3 verificado; bajo demanda | Implementa cambios y ejecuta el gate local del issue asignado. |
| Revisión | `revision` | `claudeAgent/claude-sonnet-5-5` (`effort: "high"`) | Declarado; no activado | Revisor independiente en solo lectura sobre el SHA exacto (`SOL APROBADO`/`SOL CAMBIOS`). |
| Investigación | `investigacion` | `antigravity/gemini-4-hydrogen` (`thought_level: "medium"`) | No verificado; no activado | Lectura, contraste de fuentes y comparación técnica. |
| Diseño y contenido | `diseno_contenido` | `antigravity/gemini-4-neon` (`thought_level: "medium"`) | No verificado; no activado | Contenido, interfaz y guiones cuando se requiera. |
| Operaciones | `operaciones` | `antigravity/gemini-3.8-flash` (`thought_level: "low"`) | No verificado; no activado | Tareas mecánicas cortas (conteos, formato, filtros). |

Reglas de concurrencia:

- **Coordinación no programa:** organiza el trabajo, define encargos cerrados y revisa entregas cortas; la edición corresponde al rol asignado.
- **Máximo dos especialistas activos** a la vez además de Coordinación. Revisión cuenta como especialista.
- **Un solo editor por archivo:** nunca se asignan dos especialistas para editar el mismo archivo en paralelo.
- **Activación bajo demanda:** no se abren sesiones ni roles que la tarea no necesite.

## Reglas por issue y handoff

1. **Un coder por issue:** cada issue tiene un único coder activo a la vez, elegido explícitamente en el encargo entre:
   - `antigravity/gemini-4-neon` con `thought_level: "high"` por defecto o `thought_level: "medium"` para trabajo ligero. En Antigravity la opción real expuesta por T3 es `thought_level`, no `thinking_level`.
   - `claudeAgent/claude-opus-5-6` con el nivel de `effort` indicado de forma explícita en el encargo.
2. **Contenido mínimo del handoff:** cada encargo de Coordinación fija el coder y sus opciones, la rama o commit base (`origin/main` o base apilada), los archivos permitidos y fuera de alcance, los criterios de aceptación y el gate local obligatorio.
3. **Cambio de coder:** solo procede tras detener explícitamente al coder anterior y dejar un relevo con estado, archivos modificados y trabajo pendiente.
4. **Sin sustitución automática:** ningún modelo adicional sustituye al coder por iniciativa propia. Si un proveedor o herramienta falla o agota cuota, el agente conserva el estado, informa el bloqueo y se detiene sin activar fallbacks automáticos.
5. **Entrega concisa:** al terminar, el especialista entrega a Coordinación un resumen corto (máximo 10 a 15 líneas) con rama, SHA completo, estado de PR, pruebas ejecutadas, criterios cubiertos y supuestos, sin copiar la conversación completa.

## Revisión independiente, PR y merge

- **Independencia:** el coder no se revisa a sí mismo ni lanza revisores. Revisión trabaja en solo lectura, separada tanto del coder como del hilo de Coordinación, sin heredar su conversación.
- **SHA exacto y tope de rondas:** cada revisión evalúa exactamente `git diff <base>...<head>` sobre el commit publicado. Hay como máximo **dos rondas**: la segunda comprueba únicamente los bloqueantes de la primera; no existe tercera ronda.
- **Veredicto:** según la skill local `agente-sol` vigente, el revisor es Claude Sonnet 5.5 (`effort: "high"`) y conserva el formato `SOL APROBADO <sha completo>` o `SOL CAMBIOS <sha completo>`.
- **PR y CI gate:** todo cambio se integra por PR enlazado al issue con el check `CI gate` en verde ([CONTRIBUTING.md](../../CONTRIBUTING.md)).
- **Cierre de issues:** incluir `Closes #N` únicamente si el PR cumple todos los criterios del issue; en entregas parciales usar `Refs #N`.
- **Merge tras aprobación:** por decisión del autor del 31 de diciembre de 2026, Coordinación realiza el merge cuando existe `SOL APROBADO <sha>` de la revisión independiente para el head actual y `CI gate` está en verde. No requiere otra confirmación del autor. Si cambia el head, obtener la revisión del nuevo SHA antes de integrar. Mantener las protecciones de rama y verificar el estado `MERGED` en GitHub.

## Herramientas reales de T3

- Los especialistas se ejecutan bajo demanda con `delegate_task`, usando `isolation: "worktree"` cuando necesitan un checkout aislado para editar.
- No se crean nuevos hilos superiores ni se lanzan seis sesiones automáticamente por leer esta documentación o guardar [equipo-t3/equipo.json](../../equipo-t3/equipo.json).
- El seguimiento de PRs utiliza las herramientas reales expuestas por T3 (`link_pull_request` y seguimiento de PR cuando corresponda), sin temporizadores, `schedule`, `cron`, `systemd` ni sondeos manuales.

## Excepciones frente a la plantilla base

Solutions-cards aplica cinco adaptaciones explícitas sobre la plantilla genérica de metodología privada del autor:

1. **Alternancia de coders (Neón u Opus 5.6):** el autor autorizó elegir `antigravity/gemini-4-neon` o `claudeAgent/claude-opus-5-6` como coder por issue, reemplazando el límite genérico que restringía Opus a consultor excepcional.
2. **Parámetro `thought_level` en Antigravity:** el manifiesto y los encargos usan `thought_level` (opción confirmada en el catálogo real de T3 para Antigravity) en lugar de `thinking_level`.
3. **Revisión con Claude Sonnet 5.5 (`agente-sol`):** por prioridad de las skills locales del autor, la revisión independiente usa `claudeAgent/claude-sonnet-5-5` con `effort: "high"` y formato `SOL APROBADO`/`SOL CAMBIOS`, en lugar del perfil `codex/gpt-6.2-sol` de la plantilla base.
4. **Delegación con `delegate_task`:** los especialistas se delegan con `delegate_task` y `isolation: "worktree"` bajo demanda, sin precrear seis hilos fijos.
5. **Estado público en GitHub:** el avance del proyecto reside en GitHub Issues; los registros locales de sesiones o tareas del equipo no se versionan.

## Restricciones de producto, presupuesto y privacidad

- **Azure en standby:** la voz con Azure permanece detenida hasta cumplir [el plan de reactivación](plan.md#reactivación-de-la-voz). Ninguna regla de metodología autoriza instalar su SDK, pedir claves ni simular evaluación oral.
- **Presupuesto del producto (USD 50):** el tope total de USD 50 cubre desarrollo, pruebas y operación cloud del producto hasta el 12 de febrero de 2027 ([preparación del MVP](../preparacion-mvp.md)).
- **Suscripciones existentes para agentes:** los agentes de desarrollo operan con las suscripciones ya autenticadas del autor. No configurar APIs de pago para ejecutar agentes ni compras automáticas de créditos.
- **Bedrock del producto vs. APIs de agentes:** Amazon Bedrock es el candidato del **producto** para el tutor de texto en P4 (sujeto al tope de USD 50 y a verificación previa de tarifas); no debe confundirse con APIs de pago para ejecutar agentes de desarrollo.
- **Privacidad y saneamiento:** la metodología origen es privada. No copiar prompts privados completos, contextos de otros proyectos, registros reales de sesiones ni credenciales al repositorio público.
- **Registros locales fuera de Git:** archivos locales de seguimiento del equipo como `equipo-t3/sesiones.json`, `equipo-t3/tareas.json` y `equipo-t3/*.local.json` quedan ignorados en [.gitignore](../../.gitignore) y no deben versionarse.
