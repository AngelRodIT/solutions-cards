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

## Qué cubre la base

Ampliada el 31 de diciembre de 2026 en [#26](https://github.com/AngelRodIT/solutions-cards/issues/26). Son 34 rutas con datos de demo, peor caso y vacío, y una variante con la voz pendiente. El autor tiene las mismas pantallas en Figma, en escritorio y móvil.

| Función del MVP | Rutas del prototipo |
| --- | --- |
| CV en PDF y vacante | `#objetivo`, `#pdf-leyendo`, `#pdf-escaneado`, `#pdf-protegido`, `#pdf-danado`, `#pdf-limite`, `#sin-cv` |
| Hechos confirmados y editables | `#hechos` |
| Dos habilidades y tres apoyos | `#habilidad`, `#practica`, `#practica-escrita` |
| Grabar, escuchar y enviar | `#practica-grabando`, `#practica-lista`, `#practica-analizando` |
| Transcripción corregible y revisión | `#revision` |
| Pronunciación y entonación | `#pronunciacion` y sus estados, `#pronunciacion-resultado` |
| Avisos de voz | `#voz-silencio`, `#voz-ruido`, `#voz-idioma`, `#voz-servicio`, `#voz-limite`, `#voz-microfono` |
| Resultado y repasos | `#resultado`, `#progreso` |
| Agente propio ([#23](https://github.com/AngelRodIT/solutions-cards/issues/23)) | `#agente`, `#agente-pegar`, `#agente-error`, `#agente-revisar` |
| Cuenta opcional | `#cuenta` |

`?voz=pendiente` muestra la app mientras Azure siga en standby. Es lo que debe construirse primero.

## De dónde sale cada dato de voz

El diseño solo muestra lo que [la documentación de Azure](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-pronunciation-assessment) describe. Es una guía para [#13](https://github.com/AngelRodIT/solutions-cards/issues/13), no una integración.

| En pantalla | Dato de Azure |
| --- | --- |
| Palabra subrayada, «practícala» | `ErrorType: Mispronunciation` |
| Palabra en recuadro o tachada | `Omission` o `Insertion`, con `EnableMiscue` |
| «Pausa de más» y «falta una pausa» | Confianza de `UnexpectedBreak` y `MissingBreak`. Azure sugiere un umbral de 0,75 |
| Tono | `Monotone`, sobre toda la frase. La documentación no da un umbral |
| «Sin medir» | Campo ausente. No se sustituye por cero |
| Silencio, ruido, idioma, servicio | `InitialSilenceTimeout`, `BabbleTimeout`, `NoMatch`, `Error` |
| Límites de 1 minuto y 30 segundos | Audio corto por REST: 60 s para transcribir y 30 s para evaluar |

- Azure no documenta una curva de tono ni si la voz sube o baja al final. La gráfica de entonación de la propuesta inicial no se puede construir con ese servicio.
- La división en sílabas y los consejos son contenido de la app. La página de REST no documenta resultados por sílaba.
- «Escuchar ejemplo» necesita síntesis de voz, que también sigue en standby.
- Falta confirmar la retención del audio en Azure antes de publicar el texto de privacidad.
- No se muestran puntuaciones ni niveles de inglés.

## Ideas para más adelante

Ninguna está aprobada todavía.

| Idea | Origen |
| --- | --- |
| Recuperar la ayuda en una sola tarjeta, sin mostrar las demás | Opus |
| Ver la frase en inglés que se dirá antes de confirmar un hecho | Opus |
| Mostrar el progreso como tarjetas que pierden texto | Opus |
| Probar en el inicio cómo desaparece la ayuda | Neon y Opus |
| Mantener el hueco de las palabras que se retiran | Inicial, Opus y Neon |
