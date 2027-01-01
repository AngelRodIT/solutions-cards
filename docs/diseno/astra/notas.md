# Una ficha por turno

Daniela ensaya una respuesta breve y decide cuándo retirar la ayuda. La pregunta permanece a la vista mientras cambia la pista, así conserva el hilo y lo que ya escribió.

| Antes | Después | Por qué |
|---|---|---|
| Tres versiones de una frase en portada | Dos fichas superpuestas con pregunta y respuesta | Antes de empezar se entiende qué le preguntarán y cuánto basta con contestar. |
| CV completo junto a los hechos | La decisión pendiente va primero y el fragmento del CV se despliega | La diferencia entre «yo» y «el equipo» cambia el sujeto de la respuesta. Si se descarta, desaparece el resultado. |
| Pasos y controles de grabación | Pregunta a la izquierda y ficha de escritura a la derecha, apiladas en móvil | Se puede ensayar sin micrófono. La mayor ayuda vista queda junto al envío aunque después se esconda. |
| Correcciones sobre la transcripción y repetidas debajo | Original intacto y dos pares de verbos con su motivo | Permite releer el intento sin mezclar dos versiones. |
| Sugerencias del agente ya marcadas | Selección vacía, origen y opinión de pronunciación explícitos | Cada incorporación exige una decisión. Nada pegado modifica los hechos. |
| Gráficas de dos modalidades | Próximo ensayo primero, ayuda por intento y estado oral separado | La persona sabe qué hacer mañana y qué evidencia sigue faltando. |

Conservaría el acceso de invitado, la historia de Daniela, la tipografía serif para el inglés, la traducción breve y los tres nombres de apoyo del original.

## Prueba de resistencia

El selector inferior cambia de conjunto y reinicia la sesión. También se abre con `?data=worst#practica`.
El peor caso combina nombre compuesto, puesto vacío, archivo sin espacios, frase técnica larga, cinco sugerencias y 1,284 intentos.
No encontré un límite de producto para nombre o archivo. El prototipo admite 2,000 caracteres de respuesta y 6,000 de resumen como límites de demostración.

| Problema | Corrección en prototipo.html |
|---|---|
| A 320 px con texto doble, la ficha larga inclinada ensanchaba la página 4 px. | Reduje el ángulo en móvil y lo quité hasta 360 px, líneas 111 y 116. |
| El subrayado de «migrated» casi tocaba el renglón siguiente. | Amplié el interlineado y acerqué el trazo al verbo, líneas 48 y 51. |
| El botón principal del repaso heredaba el blanco de las opciones de hechos. | Excluí el botón principal de esa regla, línea 63. |
| A 320 px una corrección se partía entre dos renglones. | Cada versión salta como unidad si cabe, línea 116. |

El archivo se puede leer entero al abrir el CV. Se omite el puesto ausente. Las listas muestran hasta cinco cambios y los tres últimos intentos.
Probé ambos conjuntos a 320, 390, 1280 y 2560 px con raíz de 16 y 32 px. Sin desbordamiento horizontal tras las correcciones.
Revisé las doce capturas, el foco con Tab, la activación con Intro, los tres apoyos, el reintento, la pregunta nueva y el guardado sin duplicados.
En Chrome, los textos visibles iniciales a 390 px superaron 4.5 a 1 frente a sus fondos en los dos conjuntos.

## Movimiento

Una pulsación con puntero comprime el botón principal al 97 % para confirmar el contacto. La transición CSS de transform dura 160 ms con cubic-bezier(.23,1,.32,1) y se invierte al soltar.
Con teclado o movimiento reducido se omite la escala. No animé navegación, pistas, correcciones ni cifras porque se consultan repetidamente y deben poder leerse de inmediato.

## Alcance

Las seis vistas usan un CV ficticio ya cargado y tres hechos confirmados. El calendario es ilustrativo, los cambios viven en memoria y la revisión reconoce dos patrones de ejemplo.
No hay extracción de PDF, tutor remoto, grabación, evaluación oral ni conexión con agentes. No probé lectores de pantalla ni dispositivos físicos.
