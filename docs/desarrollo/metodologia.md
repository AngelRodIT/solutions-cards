# Metodología multiagente en T3 para Solutions-cards

Adaptación operativa de la metodología multiagente del autor para Solutions-cards. Complementa [el MVP confirmado](../preparacion-mvp.md), [el plan de desarrollo](plan.md) y [las reglas de contribución](../../CONTRIBUTING.md). El estado del backlog sigue gestionándose únicamente en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues/1).

Esta guía y el manifiesto [equipo-t3/equipo.json](../../equipo-t3/equipo.json) son **declarativos**: guardar el manifiesto no crea sesiones en T3, no activa revisores ni instala servicios o temporizadores.

## Roles bajo demanda y concurrencia

| Rol | ID | Perfil | Alcance |
| --- | --- | --- | --- |
| Coordinación | `coordinacion` | `claudeAgent/claude-sonnet-5-6` (`effort: "low"`) | Hilo fijo. Planifica, delega, prueba la entrega, integra y elige el siguiente issue. No programa. |
| Desarrollo | `desarrollo` | `antigravity/gemini-4-neon` (`thought_level: "high"`, o `"medium"` en trabajo ligero) | Un issue, un worktree, un PR. No se revisa ni integra. |
| Relevo de desarrollo | `desarrollo` | `claudeAgent/claude-opus-5-6` (`effort` explícito) | Sin cuota de Neon o por elección del autor. Se vuelve a Neon al reiniciarse la cuota. |
| Revisión | `revision` | `codex/gpt-6.2-sol` (`reasoningEffort: "medium"`; `"high"` si el cambio toca permisos, datos personales, secretos o seguridad) | Solo lectura del diff sobre el SHA exacto. |
| Relevo de revisión | `revision` | `claudeAgent/claude-sonnet-5-6` (`effort: "high"`) | Solo si Codex informa un límite de uso, y se declara en el PR. |
| Investigación | `investigacion` | `antigravity/gemini-4-hydrogen` (`thought_level: "medium"`) | Fuentes y comparación, en lectura. |
| Diseño y contenido | `diseno_contenido` | `antigravity/gemini-4-neon` (`thought_level: "medium"`) | Interfaz y textos cuando se requiera. |
| Operaciones | `operaciones` | `antigravity/gemini-3.8-flash` (`thought_level: "low"`) | Tareas mecánicas cortas. |

El autor puede usar otro modelo en el hilo de Coordinación. Ese hilo sigue sin programar ni emitir veredictos de revisión.

Reglas de concurrencia:

- **Hasta tres issues de código a la vez**, solo si no tocan los mismos archivos ni dependen entre sí. Cuando comparten módulos, se trabajan en serie.
- **Un solo editor por archivo** y un coder por issue.
- **Números de migración reservados** por Coordinación antes de lanzar trabajo en paralelo sobre la base de datos.
- **Activación bajo demanda:** no se abren roles que la tarea no necesite.

## Modo loop

El loop encadena issues hasta encontrar una causa de parada. Avanza por eventos de T3: la entrega de un delegado o el cambio de un PR vigilado despiertan a Coordinación. No usa temporizadores, sondeos ni esperas activas.

1. **Leer el estado en GitHub**, no en el historial del chat: issues, dependencias, PR y CI.
2. **Elegir** el siguiente issue desbloqueado según prioridad y dependencias, y marcarlo `status: in progress` con su coder y su base.
3. **Delegar** desde `origin/main` actualizado. El coder abre un PR en borrador, sin force-push.
4. **Comprobar la entrega:** existen commit, push y PR, y no quedó ninguna prueba en marcha. Coordinación recorre la app real cuando cambia la interfaz y devuelve los fallos al mismo coder.
5. **Vigilar el PR** con `watch_pull_request` y terminar el turno.
6. **Revisar** en un delegado nuevo cuando `CI gate` está en verde en el head actual.
7. **Corregir** si hay `SOL CAMBIOS`. El nuevo head pasa otra vez por CI y revisión.
8. **Integrar** con `gh pr merge <n> --squash --match-head-commit <sha>`. Nunca `--admin` ni una aprobación en nombre del autor.
9. **Cerrar:** comprobar la CI de `main`, dejar de vigilar el PR, anotar la deuda y desbloquear los issues dependientes.
10. **Repetir** con el siguiente issue, sin pedir confirmación.

Los PR de interfaz se integran con las mismas compuertas. El autor recibe capturas después del merge.

### Cuándo para y pregunta

- Gasto, inicio de sesión o recursos en la nube, incluida la primera llamada real a Bedrock.
- Despliegue o publicación de la app.
- Activación de Azure o cualquier cambio en su standby.
- Licencia, alcance del MVP y otras decisiones del autor.
- Cerrar un issue sin evidencia, cambiar la protección de ramas, borrar recursos o cualquier acción irreversible sin regla escrita.
- Revisión bloqueada por un filtro de seguridad del proveedor, antes de cambiar de revisor.
- Cuota agotada sin relevo disponible. Se conserva el estado y se anota el punto de reanudación.

El autor detiene el loop en cualquier momento. El trabajo en curso se conserva en su rama.

## Reglas por issue y handoff

1. **Un coder por issue:** Neon por defecto, u Opus 5.6 como relevo o por elección del autor, siempre con el esfuerzo indicado en el encargo. En Antigravity la opción expuesta por T3 es `thought_level`, no `thinking_level`.
2. **Contenido mínimo del handoff:** objetivo en una frase; contexto con issue, base, enlaces y decisiones tomadas; criterios de aceptación con la prueba de cada uno; archivos permitidos y fuera de alcance; gate local e informe final. No se pega el chat. El coder no termina el turno con una prueba en marcha.
3. **Cambio de coder:** solo procede tras detener explícitamente al coder anterior y dejar un relevo con estado, archivos modificados y trabajo pendiente.
4. **Relevos limitados:** solo los de la tabla de roles y solo por falta de cuota. Cualquier otro fallo de proveedor se informa y detiene esa tarea.
5. **Entrega concisa:** al terminar, el especialista entrega a Coordinación un resumen corto (máximo 10 a 15 líneas) con rama, SHA completo, estado de PR, pruebas ejecutadas, criterios cubiertos y supuestos, sin copiar la conversación completa.

## Revisión independiente, PR y merge

- **Independencia:** el coder no se revisa a sí mismo ni lanza revisores. Cada revisión es un delegado nuevo, en solo lectura, sin el historial del coder ni de Coordinación.
- **SHA exacto:** evalúa `git diff <base>...<head>` sobre el commit publicado. Si cambia el head, hace falta otro veredicto.
- **Qué busca:** criterios no cumplidos, errores de corrección, permisos, datos y seguridad, cambios fuera de alcance y regresiones. Cada hallazgo lleva `archivo:línea`, severidad y escenario. También declara lo que no pudo verificar.
- **Veredicto:** `SOL APROBADO <sha completo>` o `SOL CAMBIOS <sha completo>`. En relevo, `CLAUDE APROBADO` o `CLAUDE CAMBIOS`.
- **Tope:** dos revisiones y dos correcciones por PR, más una ronda extraordinaria si el revisor la recomienda. La segunda revisión mira los bloqueantes de la primera.
- **Rondas agotadas:** se integra y se abre un issue con la deuda, su escenario y su prioridad. Excepción de este proyecto: no se integra un cambio que exponga secretos o datos personales, o que permita gasto sin límite. En ese caso el loop para y pregunta.
- **Aprobado con menores:** se integra y los menores pasan a un issue. Un menor que sea una regresión del propio PR se corrige antes.
- **PR y CI gate:** todo cambio se integra por PR enlazado al issue con `CI gate` en verde ([CONTRIBUTING.md](../../CONTRIBUTING.md)).
- **Cierre de issues:** `Closes #N` solo si el PR cumple todos los criterios; si no, `Refs #N`.
- **Merge tras aprobación:** por decisión del autor del 31 de diciembre de 2026, Coordinación integra sin otra confirmación cuando se cumplen estas compuertas sobre el head actual. Se mantienen las protecciones de rama y se verifica el estado `MERGED`.

## Herramientas reales de T3

- Los especialistas se ejecutan con `delegate_task`, usando `isolation: "worktree"` cuando editan. Un coder ya lanzado continúa con `t3_thread_send` a su hilo.
- No se crean nuevos hilos superiores ni se lanzan seis sesiones automáticamente por leer esta documentación o guardar [equipo-t3/equipo.json](../../equipo-t3/equipo.json).
- El seguimiento de PRs utiliza las herramientas reales expuestas por T3 (`link_pull_request` y seguimiento de PR cuando corresponda), sin temporizadores, `schedule`, `cron`, `systemd` ni sondeos manuales.

## Excepciones frente a la plantilla base

1. **Loop por eventos.** La plantilla ofrece un barrido programado. Aquí no se crea: el loop depende de las notificaciones de T3 y se reanuda con un mensaje del autor si se interrumpe.
2. **Interfaz sin retención.** Los PR de interfaz no esperan una revisión visual previa, por la decisión del autor de integrar tras la aprobación de Sol.
3. **Opus como coder a elección del autor**, además de relevo por cuota.
4. **Parámetro `thought_level`** en Antigravity, confirmado en el catálogo de T3.
5. **Sin integrar con secretos, datos personales expuestos o gasto sin límite**, aunque se agoten las rondas.
6. **Estado público en GitHub.** Los registros locales de sesiones no se versionan.

La revisión con Claude Sonnet 5.5, usada hasta el PR #28, queda sustituida por Sol con relevo de Claude.

## Restricciones de producto, presupuesto y privacidad

- **Azure en standby:** la voz con Azure permanece detenida hasta cumplir [el plan de reactivación](plan.md#reactivación-de-la-voz). Ninguna regla de metodología autoriza instalar su SDK, pedir claves ni simular evaluación oral.
- **Presupuesto del producto (USD 50):** el tope total de USD 50 cubre desarrollo, pruebas y operación cloud del producto hasta el 12 de febrero de 2027 ([preparación del MVP](../preparacion-mvp.md)).
- **Suscripciones existentes para agentes:** los agentes de desarrollo operan con las suscripciones ya autenticadas del autor. No configurar APIs de pago para ejecutar agentes ni compras automáticas de créditos.
- **Bedrock del producto vs. APIs de agentes:** Amazon Bedrock es el candidato del **producto** para el tutor de texto en P4 (sujeto al tope de USD 50 y a verificación previa de tarifas); no debe confundirse con APIs de pago para ejecutar agentes de desarrollo.
- **Privacidad y saneamiento:** la metodología origen es privada. No copiar prompts privados completos, contextos de otros proyectos, registros reales de sesiones ni credenciales al repositorio público.
- **Registros locales fuera de Git:** archivos locales de seguimiento del equipo como `equipo-t3/sesiones.json`, `equipo-t3/tareas.json` y `equipo-t3/*.local.json` quedan ignorados en [.gitignore](../../.gitignore) y no deben versionarse.
