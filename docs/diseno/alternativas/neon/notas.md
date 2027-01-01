# Contra-diseño Solutions-cards

## Idea central
Cambiar el tono de «panel corporativo frío» a un **cuaderno de ensayo cálido** donde cada práctica se vive sobre una tarjeta física sin distracciones laterales. El foco está en el gesto real de retirar pistas palabra por palabra dentro de la misma tarjeta y priorizar decisiones pendientes antes que texto pasivo.

## Cambios principales
| Antes (prototipo base) | Después (contra-diseño) | Por qué |
| --- | --- | --- |
| Fondo azul grisáceo `#f7f9fc` + acento azul SaaS `#0369a1` y `Hanken Grotesk` + `Source Serif 4`. | Papel cálido `#F7F4EE`, tarjetas marfil `#FFFDF9`, tinta verde pino `#0F5C4D`, `Plus Jakarta Sans` + `Newsreader` + `JetBrains Mono`. | Baja la tensión de entrevista y refuerza la metáfora táctil de tarjeta de estudio («Solutions-cards») con contraste AA/AAA. |
| `#practica` en 2 columnas con barra de 4 pasos y 3 enlaces que saltan a pantallas distintas por nivel de apoyo. | Escenario centrado de 1 columna (`780px`); el selector cambia el nivel **en vivo** sobre la misma tarjeta y los hechos viven en un cajón plegable. | Quita ruido visual al hablar, evita recargas entre niveles y registra visiblemente la «mayor ayuda vista en este intento». |
| `#inicio` con escalera estática de 3 filas repetidas. | Tarjeta interactiva en el hero para probar el retiro de ayuda antes de empezar + tarjetas de las 2 habilidades. | Enseña la mecánica central haciéndola, no leyéndola. |
| `#hechos` con el hecho pendiente al final de una lista plana y el CV primero en móvil. | Hechos pendientes fijados arriba, resolución interactiva en vivo y orden priorizado en móvil (hechos antes que CV). | Impide perder el bloqueo que frena el inicio de la práctica. |
| `#revision` repartido en 3 zonas (transcripción, tabla de arreglos y barra lateral de ideas). | Flujo lineal: titular + chips de cobertura de ideas arriba, transcripción anotada y tarjetas `Antes → Mejor`. | Conecta al instante qué ideas faltaron con qué verbos ajustar. |
| `#agente-revisar` mezcla idioma y pronunciación en una sola lista. | Dos bloques separados: «Expresión e idioma» (marcados) y «Pronunciación · opinión del agente» (ámbar, sin marcar por defecto). | Hace obvia la frontera de confianza y evita confundir opinión del agente con práctica oral medida. |
| `#progreso` con filas simples y matriz de círculos sueltos. | Tarjetas accionables con cadencia (`Día 1/3/7`) + tablas comparables separadas para Oral y Escrito con scroll horizontal seguro. | Claridad inmediata de qué toca hoy sin notas de nivel ni porcentajes de pronunciación. |

## Qué rompió el peor caso (`?data=worst`) y cómo quedó
1. **Script literal en datos (`</script>`)**: cerraba prematuramente el `<script>` inline al parsear HTML. Se escapó como `<\/script>` y todo texto de usuario pasa por `esc()`.
2. **Desborde a 320 px en `#agente-revisar`**: el token `createIdempotentPaymentIntentWithRetry()` salía de la tarjeta en «Dijiste». Se añadió `overflow-wrap: anywhere` a `.pick-body p`.
3. **Navegación recortada a 390/320 px**: «Tu agente» y «Progreso» se cortaban en el borde derecho. Se pasó `.nav` a `flex-wrap: wrap` compacto en móvil.
4. **Icono centrado en archivo largo (`#hechos`)**: el icono flotaba al medio de 7 líneas. Se alineó arriba (`align-items: flex-start`).
5. **Conteo de 4 dígitos sin separador (`1284`)**: se activó `Intl.NumberFormat('es-ES', { useGrouping: 'always' })` → `1.284`.

## Animaciones aplicadas
- **Pulso de botón (`.btn`, `.mic-btn`, `.seg-btn`)**: feedback táctil, `transform: scale(0.97)`, `140ms cubic-bezier(0.23, 1, 0.32, 1)`.
- **Selector de nivel de apoyo (`.seg-thumb` + `.say .w-inner`)**: indicación de estado y continuidad espacial, `transform` `200ms cubic-bezier(0.77, 0, 0.175, 1)` y `opacity` `180ms cubic-bezier(0.23, 1, 0.32, 1)`.
- **Cajón de hechos en `#practica` (`.drawer-panel`)**: evita saltos bruscos, `grid-template-rows` y `opacity` en `200ms cubic-bezier(0.23, 1, 0.32, 1)`.
- **Toast de confirmación (`.toast`)**: feedback de estado, `opacity` + `translateY(10px) scale(0.96)` → reposo en `220ms cubic-bezier(0.23, 1, 0.32, 1)`.
- Todo respeta `@media (prefers-reduced-motion: reduce)` y `@media (hover: hover) and (pointer: fine)`.

## Qué rechacé animar
- **Cambio de pantalla por hash**: navegación frecuente y por teclado; debe ser instantánea.
- **Cambio `Demo / Peor caso`**: herramienta de revisión; intercambio instantáneo sin transición.
- **Onda de audio en reposo y tarjetas al pasar el ratón**: distraen al leer inglés en voz alta; la onda solo se mueve al grabar y el hover solo ajusta borde/color.

## Qué conservaría del original
La dualidad tipográfica (sans para la interfaz en español, serif para el inglés que se lee o dice), el ocultamiento palabra por palabra preservando los huecos, la trazabilidad CV ↔ hechos y el tono honesto sin gamificación ni notas de nivel.
