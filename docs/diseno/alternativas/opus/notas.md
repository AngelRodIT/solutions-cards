# Contra-diseño: la tarjeta que pierde tinta

**Idea central.** Cada hecho confirmado es una tarjeta, y esa misma tarjeta pasa por práctica, revisión y repasos. La ayuda es la tinta: se retira por pasos sin que ninguna palabra cambie de sitio, y el rotulador amarillo marca siempre lo que se queda como pista.

## Cambios importantes

| Antes | Después | Por qué |
| --- | --- | --- |
| La ayuda se cambia para toda la respuesta | Selector general y, además, ayuda en cada tarjeta | Quien se bloquea lo hace en una idea. Recuperar una sola no regala las demás |
| Frase corrida y huecos subrayados | Un renglón por pausa al hablar; las claves conservan su posición | Dice dónde respirar y permite recordar por el sitio |
| Claves en azul, parecidas a un enlace | Marcadas con rotulador | Se ve qué va a quedar antes de quitar el resto |
| Hechos en una columna aparte al practicar | Cada tarjeta es un hecho, con su idea en español | Un solo lugar donde mirar mientras se habla |
| «¿Quién lo hizo?» con tres botones cortos | Cada opción enseña la frase en inglés que se dirá | Se entiende la consecuencia. Lo no confirmado deja un hueco, no una frase |
| CV completo junto a la lista de hechos | Cada hecho al lado de su fragmento del CV | Evita leer dos veces lo mismo y mantiene el origen |
| Transcripción, lista de correcciones e ideas por separado | Una fila por tarjeta: qué dijiste, qué cambia y por qué | Tres zonas contaban lo mismo. «Were» pasa a ser pista en el segundo intento |
| Pronunciación mezclada con los otros fallos del agente | Sección propia, punteada, sin marcar y con su autor | La opinión del agente no debe parecer una medición |
| Progreso con puntos en una rejilla | Tarjetas en miniatura con la tinta que quedaba ese día | Se lee sin leyenda. Hablar y escribir siguen separados |
| Barra de cuatro pasos | Hechos, Practicar, Repasos | Quien vuelve al tercer día no está en un asistente |
| Todo en fondo claro | Mesa clara para preparar, pizarra oscura para hablar | El cambio de fondo avisa de que toca hablar |

## Qué rompió el peor caso

| Valor | Qué pasó | Cómo quedó |
| --- | --- | --- |
| `</script>` en los datos de prueba | Cerró el script y dejó la página en blanco | Barra escapada en los datos; todo texto se escapa al pintarlo |
| `payments-reconciliation-service.eu-west-1…` | La marca de corrección se volvió un bloque amarillo de varias líneas | Los textos largos se marcan línea a línea |
| Pausa que no cabe en su renglón | Parecía una pausa nueva | La continuación va sangrada |
| Frase sin palabras clave | Evitado al diseñar: habría salido una tarjeta vacía | Se marcan sus tres palabras más largas |
| Corrección idéntica a lo dicho | Salía marcada para practicar | Avisa «Es la misma frase» y empieza sin marcar |
| Pregunta de 120 caracteres, 6 tarjetas | Empujaba las tarjetas; asomaban bajo la grabadora | Letra menor desde 80 caracteres y franja tapada |
| 1284 intentos, 0 escritos, 1 frase | El total no cuadraba con los 5 visibles | Recuento corregido; singular y vacío con texto propio |
| Cabecera a 320 px | «Guardar historial» caía a otra línea | Marca más compacta |

`?data=vacio` enseña la primera visita. No aparece en el control porque el encargo pide dos posiciones.

## Animaciones

| Qué | Propósito | Duración y curva |
| --- | --- | --- |
| Retirar ayuda | Ver qué se va y qué queda | Opacidad, 280 ms, `ease` |
| Pedir ayuda | Respuesta inmediata a quien se bloquea | Opacidad, 140 ms, `ease` |
| Selector de ayuda | Estado: fondo y texto cambian a la vez | `clip-path`, 250 ms, `cubic-bezier(.77,0,.175,1)` |
| Trazo sobre la corrección | Llevar la vista a la pista siguiente | `scaleX`, 300 ms, `cubic-bezier(.23,1,.32,1)`, 70 ms entre palabras |
| Halo del micrófono | Confirmar que graba (nivel simulado) | `scale`, 140 ms, `linear` |
| Atenuar el menú al grabar | Dejar solo lo que se usa | Opacidad, 200 ms, `ease` |
| Pulsación y aviso | Respuesta; entra y sale por arriba | 160 ms con la misma curva de salida; 400 ms, `ease` |

Con teclado no se anima nada. Con movimiento reducido quedan opacidad y color.

**Rechacé animar:** el paso entre pantallas y el reparto de tarjetas (se ven muchas veces), una demostración automática en inicio (quien lee despacio pierde la frase), las miniaturas de progreso (son datos) y una onda de audio (distrae al hablar).

**Conservaría del original:** la promesa de inicio, los tres niveles y sus nombres, el inglés con letra propia, la vía escrita, el origen de cada hecho y el tono sin notas ni porcentajes.

**Límites del prototipo:** no graba ni evalúa. La revisión es siempre la del ejemplo y editar un hecho no rehace su frase. Cuenta, subida de PDF y pegado del resumen solo muestran un aviso.
