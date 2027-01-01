# Diseño de la interfaz

**Base elegida: [Astra](astra/notas.md).** Decisión del autor del 31 de diciembre de 2026. Las demás propuestas se conservan para recuperar ideas y no definen la interfaz.

![Inicio y práctica de las cuatro propuestas](comparacion.png)

## Cómo ver los prototipos

GitHub muestra el código de los archivos HTML. Para usarlos, clona el repositorio y abre `prototipo.html` en el navegador. El control inferior cambia entre datos de demo y peor caso.

| Propuesta | Archivos | Estado |
| --- | --- | --- |
| Astra | [prototipo](astra/prototipo.html), [notas](astra/notas.md), [capturas](astra/capturas) | **Base** |
| Opus | [prototipo](alternativas/opus/prototipo.html), [notas](alternativas/opus/notas.md), [capturas](alternativas/opus/capturas) | Referencia |
| Neon | [prototipo](alternativas/neon/prototipo.html), [notas](alternativas/neon/notas.md), [capturas](alternativas/neon/capturas) | Referencia |
| Inicial | [prototipo](alternativas/inicial/prototipo.html), [notas](alternativas/inicial/notas.md), [vista general](alternativas/inicial/capturas/vista-general.png) | Referencia, 25 pantallas |

Son prototipos con datos ficticios. No graban, no evalúan respuestas y no conectan con agentes. Su código no se copia a la app sin revisarlo.

## Qué define la base

- Una ficha por turno: la pregunta permanece a la vista mientras cambia la ayuda.
- La duda sobre un hecho va primero y el fragmento del CV se despliega al pedirlo.
- La respuesta original queda intacta. Las correcciones aparecen debajo con su motivo.
- Las sugerencias del agente propio empiezan sin seleccionar.

## Qué falta en la base

Astra diseñó seis pantallas y solo la práctica escrita. Antes de darla por completa hay que llevar a su estilo:

- Carga del CV y vacante, con el aviso de PDF escaneado.
- Elección de habilidad, pregunta nueva y resultado.
- Grabación, pronunciación y entonación. Siguen siendo parte del MVP, con Azure en standby.
- Preparación del mensaje para el agente propio y errores al pegar el resumen.
- Cuenta opcional y estados vacíos.

La propuesta inicial tiene una versión de todas ellas que sirve como referencia de contenido.

## Ideas para más adelante

Ninguna está aprobada todavía.

| Idea | Origen |
| --- | --- |
| Recuperar la ayuda en una sola tarjeta, sin mostrar las demás | Opus |
| Ver la frase en inglés que se dirá antes de confirmar un hecho | Opus |
| Mostrar el progreso como tarjetas que pierden texto | Opus |
| Cambiar entre voz y texto en la misma pantalla | Neon |
| Probar en el inicio cómo desaparece la ayuda | Neon y Opus |
| Mantener el hueco de las palabras que se retiran | Inicial, Opus y Neon |
