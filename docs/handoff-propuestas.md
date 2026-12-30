# Handoff para proponer el MVP

Este encargo ya terminó y las tres propuestas están guardadas. Para continuar el proyecto, consultar primero [las decisiones posteriores del autor](preparacion-mvp.md#decisiones-confirmadas-el-30-de-diciembre). Incluyen PDF obligatorio y dos habilidades desde v1. Prevalecen sobre los recortes sugeridos en las propuestas originales.

La siguiente fase se prepara en [el plan de desarrollo](desarrollo/plan.md) y [la arquitectura](desarrollo/arquitectura.md). Azure está en standby por instrucción posterior del autor. Este handoff se conserva como registro de las propuestas, no como encargo de integración vigente.

## Encargo

Elabora una propuesta de MVP para el entrenador de entrevistas en inglés descrito en [el contexto](contexto-proyecto.md). Identifica la información que necesitas del autor antes de implementar.

El usuario aclaró que quiere propuestas y preguntas. Esta tarea termina con un documento revisable. La implementación, el despliegue y la creación de recursos quedan para una fase posterior.

## Cómo trabajar

1. Lee el contexto y comprueba los archivos del repositorio que cambien tu propuesta.
2. Distingue decisiones del autor, recomendaciones anteriores, suposiciones propias y bloqueos observados.
3. Propón una experiencia que pueda terminarse antes del 15 de enero de 2027 y mantenerse accesible hasta el 12 de febrero.
4. Explica los recortes de alcance y conserva las necesidades explícitas del autor. Si propones aplazar una, señala el conflicto y pide una decisión.
5. Formula preguntas que permitan elegir entre alternativas concretas. Avanza con supuestos declarados en los puntos que no bloqueen la propuesta.
6. Escribe únicamente tu archivo asignado en `docs/propuestas/`. Los otros agentes comparten el workspace.

Haz el análisis personalmente. No crees subagentes, cuentas, recursos, commits, PRs o publicaciones. No instales dependencias ni modifiques el código de aplicación. Las consultas de lectura están permitidas. No necesitas credenciales para entregar la propuesta.

## Entregable requerido

Escribe en español, con estos contenidos:

- Promesa del producto en una frase y un caso de uso concreto.
- Recorrido de la primera sesión, incluido el comportamiento para inglés básico y la falta de CV.
- Alcance mínimo imprescindible, ampliaciones opcionales y exclusiones de esta edición.
- Funciones del tutor, decisiones controladas por la app y hechos que debe confirmar el usuario.
- Recomendación del modelo y de voz. Conserva la diferencia entre viabilidad técnica y elegibilidad del concurso.
- Arquitectura mínima y datos necesarios. Separa lo confirmado de lo pendiente de una prueba real.
- Criterios observables para saber que el MVP funciona. Incluye mejora con menor ayuda y una pregunta nueva.
- Plan de trabajo por hitos, camino crítico y decisiones necesarias antes de cada hito.
- Riesgos concretos y opciones de resolución. Incluye Azure, costos, acceso del evaluador y sesiones cloud vencidas.
- Hasta ocho preguntas al autor. Distingue las que bloquean el trabajo de las que permiten un valor predeterminado. Recomienda una opción y explica su efecto.
- Supuestos y objeciones a la propuesta anterior. No inventes confirmaciones del usuario o de los organizadores.

No prometas validez oficial de niveles de inglés, mediciones acústicas a partir de una transcripción, contratación o elegibilidad sin evidencia.

## Asignación de propuestas independientes

Cada agente debe cubrir el entregable completo. El énfasis cambia para obtener perspectivas distintas:

| Agente solicitado | Configuración | Archivo propio | Énfasis |
| --- | --- | --- | --- |
| Opus 5.6 | Claude, `claude-opus-5-6`, `effort=medium` | `propuestas/opus.md` | Producto, aprendizaje y recorrido adaptado al inglés inicial. |
| Astra 6.3 | Codex, `gpt-6.3-astra`, `reasoningEffort=medium` | `propuestas/astra.md` | Arquitectura, datos, evaluación y viabilidad del MVP. |
| Agy Hydrogen | Antigravity, `gemini-4-hydrogen`, `thought_level=medium` | `propuestas/hydrogen.md` | Experiencia, diferenciación, demostración y claridad de las preguntas. |

Estos son modelos para elaborar propuestas en T3. No son modelos elegidos para el tutor de la aplicación.

## Criterio de finalización

La propuesta está lista cuando un desarrollador puede identificar la primera entrega verificable y el autor puede contestar las decisiones pendientes sin releer la conversación.

En la respuesta final, enlaza el documento, resume el alcance recomendado e indica las tres preguntas más decisivas. Informa si alguna herramienta o proveedor impidió terminar.
