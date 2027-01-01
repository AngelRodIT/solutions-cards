# Pasada de diseño con emil-design-eng, break-ui y animate

Ver `prototipo.html`. Abajo al centro se cambia entre Demo, Peor caso y Vacío (`?data=demo|peor|vacio`).

## Cambios

| Antes | Después | Por qué |
| --- | --- | --- |
| Cambiar de apoyo cargaba otra pantalla | Cambia en la misma frase | Se ve qué palabras pierdes |
| La ayuda usada no se mostraba | «Ayuda que viste en este intento» guarda la mayor | Es un requisito del MVP y evita falsos avances |
| El hecho pendiente iba el último | Va primero, con borde propio | Es lo único que bloquea el paso |
| Etiqueta «Confirmado» en cada fila | Un título y un contador | Repetía lo mismo en todas las filas |
| En móvil, el CV iba antes que los hechos | Primero los hechos | La tarea es confirmar |
| Pestañas y agentes sin comportamiento de botón | Botones con foco y estado | Teclado y lectores de pantalla |
| Botones sin respuesta al pulsar | `scale(0.97)`, 160 ms | Confirma la pulsación |
| «Practicar» solo cambiaba de color | Subrayado más grueso | No depende del color |
| La práctica escrita terminaba en la revisión | Llega al resultado | Es lo primero que construirá el front |

## Peor caso

| Gravedad | Qué se rompía | Solución |
| --- | --- | --- |
| Rota | Un nombre de PDF largo aplastaba la columna de la vacante | Columnas con mínimo 0 y corte en el centro del nombre |
| Rota | Sin hechos confirmados se mostraban frases personales | Pantalla «Primero confirma un hecho» |
| Rota | `<script>` y `<b>` pegados se habrían interpretado | Se escapan al mostrarlos |
| Fea | «1 fallos», «1 repasos» | Singular y plural |
| Fea | Más de cinco días no cabían en el progreso | Últimos cinco días |
| Frágil | No había pantallas vacías | CV, hechos, repasos y progreso vacíos |

## Movimiento

| Qué | Propósito | Valores |
| --- | --- | --- |
| Palabras que se retiran | Explicar el cambio de apoyo | Opacidad, 200 ms, `cubic-bezier(0.23, 1, 0.32, 1)` |
| Pestaña activa | Indicar estado | `clip-path`, 200 ms, `cubic-bezier(0.77, 0, 0.175, 1)` |
| Pulsación | Respuesta | `scale(0.97)`, 160 ms |
| Aviso de error | Evitar un salto brusco | Opacidad y 6 px, 200 ms |
| Grabación | Progreso | `clip-path` lineal, lo que dure |

Con teclado, el cambio de apoyo es inmediato. Con movimiento reducido no hay desplazamientos.
Sin animar: paso entre pantallas, gráfico de progreso, lista de repasos y onda en reposo.

## Decisiones pendientes

- Límite de hechos por CV. Con 14, la lista es larga; propongo mostrar primero los útiles para la vacante.
- Longitud máxima de la vacante y del resumen pegado. No hay límite definido.
