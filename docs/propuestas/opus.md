# Propuesta de MVP: producto, aprendizaje e inglés básico

Autor: Opus 5.6. Fecha: 30 de diciembre de 2026. Estado: borrador para decisión del autor. No se ha implementado nada.

Etiquetas usadas:

- **[Autor]**: decisión explícita del autor, recogida en [el contexto](../contexto-proyecto.md).
- **[Previa]**: recomendación de la conversación anterior, todavía abierta.
- **[Propuesta]**: recomendación de este documento.
- **[Comprobado]**: leído en documentación o en la skill instalada el 30 de diciembre. No significa probado en la cuenta.
- **[Pendiente]**: necesita una prueba real o una respuesta.

## 1. Resumen para decidir

**Promesa.** Cuenta tu experiencia en TI en español y aprende a decirla en inglés, en voz alta y cada vez con menos ayuda, para la vacante que buscas.

**Qué recomiendo construir.** Un solo ciclo completo: un hecho real del usuario se convierte en una respuesta corta, el usuario la dice, corrige una cosa, la repite con menos ayuda y después contesta una pregunta distinta con el mismo hecho.

**Las tres decisiones que más cambian el producto:**

1. El avance se mide por *ideas comunicadas con cierta ayuda*, no por una nota de inglés (sección 5).
2. La voz se divide en dos pasos: respuesta libre para el contenido y frase conocida para la pronunciación (sección 6).
3. Azure Speech entra como proveedor de voz con fecha límite de decisión, el 4 de enero. Sin él no se cumple la corrección de pronunciación que pidió el autor (sección 7).

**Primera entrega verificable.** Un tramo vertical con un caso ficticio fijo, micrófono real y sin login, descrito en la sección 10.

## 2. Caso de uso concreto

Persona ficticia: Mariana, técnica de soporte, busca un puesto de *IT Support Analyst*. Lee inglés simple con esfuerzo y se bloquea al hablar. No tiene CV actualizado. El ejemplo es de soporte, pero el producto acepta cualquier rol de TI **[Autor]**.

| Momento | Lo que ocurre |
| --- | --- |
| Cuenta en español | «Las impresoras fallaban cada lunes. Vi que el servidor se reiniciaba el domingo y cambié el orden de arranque». |
| La app separa hechos | Problema: fallo cada lunes. Acción: revisó y cambió el orden de arranque. Resultado: falta. |
| El tutor pregunta | «¿Qué pasó después del cambio?». Mariana responde: «Dejó de fallar». |
| Mariana confirma | Tres hechos quedan marcados como suyos. |
| Primera respuesta | "The printers failed every Monday. I changed the server startup order. The problem stopped." |
| Con menos ayuda | Solo ve tres palabras: *printers*, *startup order*, *stopped*. |
| Pregunta nueva | "Tell me about a change you made at work." Usa los mismos hechos sin la plantilla. |

Si Mariana no da un porcentaje, el tutor no escribe uno. La frase correcta es la que ella puede decir y defender, no la más elegante.

## 3. Primera sesión

Objetivo **[Propuesta]**: que una persona principiante termine diciendo dos o tres frases verdaderas sobre su trabajo, con menos ayuda que al empezar. Duración objetivo: 12 a 15 minutos, por comprobar con usuarios.

Toda la interfaz está en español. El inglés aparece solo como material de práctica y siempre con traducción disponible.

| Paso | Qué hace el usuario | Regla importante |
| --- | --- | --- |
| 1. Meta | Pega una vacante o escribe un puesto. | Si solo hay puesto, la app dice que usará requisitos generales y no los atribuye a una empresa. |
| 2. Experiencia | Pega su CV en texto o contesta tres preguntas en español. | Sin CV, el recorrido es igual de completo. |
| 3. Confirmación | Acepta, corrige o borra cada hecho. | Nada sin confirmar entra en una respuesta. |
| 4. Punto de partida | Elige cómo se siente, lee una frase y contesta una pregunta corta. | Decide la ayuda inicial. No muestra un nivel oficial. |
| 5. Primer intento | Escucha el ejemplo y responde en voz alta. | Puede repetir antes de enviar. |
| 6. Revisión | Ve qué ideas llegaron y como máximo dos correcciones. | Explicación en español, con la frase corregida. |
| 7. Pronunciación | Repite una frase propia de hasta 12 palabras. | Marca una o dos palabras para practicar. |
| 8. Segundo intento | Misma pregunta con un escalón menos de ayuda. | Si se bloquea, recupera la ayuda sin penalización. |
| 9. Cierre | Ve antes y después, y la fecha del próximo repaso. | La pregunta nueva llega aquí si queda energía, o abre la sesión siguiente. |

### Comportamiento para inglés básico

- **Botón «No sé cómo decirlo».** El usuario lo explica en español, por voz o texto. El tutor devuelve una frase corta. La app cambia el idioma de reconocimiento, porque mezclar idiomas en una grabación perjudica la evaluación **[Comprobado, nota de transparencia de Microsoft]**.
- **Frases cortas.** Una idea por frase y unas 10 palabras como máximo en los dos primeros escalones.
- **Sin pantalla en blanco.** Siempre hay un inicio de frase, un ejemplo audible o una palabra clave, según el escalón.
- **Silencio o respuesta en español.** No es un error. La app baja un escalón y ofrece la frase por partes.
- **Términos técnicos.** Se conservan como los usa la persona. Antes de corregir, la app pregunta «¿Dijiste esto?» y permite arreglar la transcripción.
- **Sin micrófono.** Puede escribir la respuesta. Ese intento sirve para contenido y no registra pronunciación.

### Sesiones siguientes

Entre 8 y 10 minutos: un repaso vencido, una respuesta y una pregunta nueva. Es el plan diario prometido en la dirección aceptada por el autor. La app lo compone con reglas, sin generar un calendario largo por IA.

## 4. Alcance

### Imprescindible

- Vacante pegada o puesto libre.
- Experiencia por preguntas en español o CV pegado como texto.
- Hechos con confirmación y procedencia.
- Punto de partida breve y cuatro escalones de ayuda.
- Tres tipos de pregunta: presentarse, explicar un proyecto y justificar una decisión **[Previa]**. Comparten un solo motor de práctica.
- Respuesta hablada, transcripción editable y evaluación de pronunciación de una frase conocida **[Autor]**.
- Repaso espaciado de frases propias y pregunta nueva.
- Progreso con antes y después, siempre junto a la ayuda usada.
- Cuenta, borrado de datos, límites de consumo y demostración pública.

### Orden de recorte

Si el plazo aprieta, se recorta de arriba abajo:

1. Reproducir intentos de sesiones anteriores. Queda solo la escucha del intento actual.
2. Justificar una decisión como tercer tipo de pregunta.
3. Diagnóstico con lectura en voz alta. Queda la autoevaluación más una respuesta.

No se recortan la pronunciación, la confirmación de hechos, la reducción de ayuda ni la pregunta nueva. Sin ellas el producto es un chat con traducción.

### Ampliaciones opcionales, en este orden

1. PDF con extracción de texto en el navegador y revisión por el usuario, sin guardar el archivo.
2. Entrada de invitado con un clic.
3. Prosodia. Solo existe para `en-US` y se cobra aparte **[Comprobado]**.
4. Más tipos de pregunta y una entrevista simulada completa.

### Fuera de esta edición

Certificaciones, otros idiomas, conversación en tiempo real, avatar, aplicación automática a empleos, notificaciones, app móvil nativa, pagos, rachas y clasificaciones, y notas globales de inglés.

**Conflicto que requiere decisión.** El CV es una entrada deseada por el autor. Propongo aceptarlo como texto y dejar el PDF como primera ampliación. Es un aplazamiento de formato, no de función (pregunta 5).

## 5. Modelo de aprendizaje

### Escalones de ayuda

Son una descripción del apoyo recibido. No equivalen a niveles MCER.

| Escalón | Qué ve el usuario | Qué se espera |
| --- | --- | --- |
| A. Acompañado | Pregunta traducida, frase completa, audio y traducción | Decir 2 frases de hasta 8 palabras |
| B. Con estructura | Inicio de cada frase y banco de palabras | Completar 3 frases con sus hechos |
| C. Con pistas | De 3 a 5 palabras clave | Construir 3 o 4 frases |
| D. Sin ayuda | Solo la pregunta en inglés | Responder con sus palabras |

### Punto de partida

| Señal | Escalón inicial |
| --- | --- |
| No responde, responde en español o pide la frase | A |
| Comunica una idea en inglés | B |
| Comunica dos o más ideas con pausas o errores que no impiden entender | C |
| Comunica todas las ideas y el usuario lo confirma | D |

Si hay duda, se elige el escalón con más ayuda. El usuario puede cambiarlo.

### Regla de avance

Cada pregunta tiene de dos a cuatro **ideas objetivo**, tomadas de hechos confirmados. Por ejemplo: problema, acción y resultado.

- Si comunica todas las ideas, el siguiente intento quita un escalón.
- Si falta una, repite en el mismo escalón con una corrección concreta.
- Si falla dos veces, recupera un escalón.
- La pronunciación orienta ejercicios. Nunca bloquea el avance de escalón.

Una idea cuenta como comunicada solo si el modelo señala el fragmento de la transcripción que la contiene y la app comprueba que ese fragmento existe. Si no existe, la idea queda sin evaluar.

### Repaso

Se repasan frases propias en contexto, no palabras sueltas. El usuario ve la situación en español y la dice en inglés.

Regla inicial **[Propuesta]**: intervalos de 1, 3 y 7 días. Un fallo vuelve a 1 día. La fecha la calcula la app. Un algoritmo más complejo no aportaría evidencia con dos semanas de datos.

### Qué se puede afirmar

| Afirmación | Permitida cuando |
| --- | --- |
| «Dijiste la misma respuesta con menos ayuda» | Mismas ideas y escalón menor |
| «Usaste tu experiencia en una pregunta nueva» | Pregunta no vista, ideas comunicadas y ayuda indicada |
| «Lo recordaste después de 3 días» | Han pasado días reales |
| «Tu inglés mejoró un nivel» o «estás listo para la entrevista» | Nunca en este MVP |

Repetir una frase minutos después muestra práctica, no retención. La demo debe decirlo. Si adelanta el calendario para enseñar un repaso, lo rotula como simulación.

## 6. Tutor, app y usuario

| Responsable | Hace |
| --- | --- |
| Tutor (IA) | Extrae requisitos de la vacante. Pregunta por hechos que faltan. Propone frases al escalón dado. Señala ideas presentes con cita. Sugiere hasta dos correcciones y una pregunta nueva. |
| App (reglas) | Decide escalón, repasos, límites, permisos y qué se guarda. Valida la forma de cada respuesta del modelo. Elige qué corrección se muestra. |
| Usuario | Confirma hechos, transcripción y frase final. Puede rechazar una corrección o borrar todo. |

**Hechos que el usuario debe confirmar:** cargo, tecnologías, su papel frente al del equipo, acciones, resultados, cifras, fechas y nombres. La app compara cifras y nombres propios de cada frase generada con los hechos confirmados. Si aparece uno nuevo, descarta la frase o pregunta. Esta comprobación no detecta toda exageración, por eso la confirmación final sigue siendo humana.

**Prioridad de correcciones:** primero lo que impide entender, luego lo que cambia el significado, después lo que se repite. El resto se omite.

**Dimensiones de retroalimentación [Previa]:** mantengo estructura, vocabulario con gramática y pronunciación. En conocimiento técnico propongo que el tutor pregunte cuando algo sea ambiguo, sin puntuarlo. Un modelo pequeño que juzga mal una decisión técnica dañaría la confianza del usuario.

**Contenido no confiable.** Vacante, CV y transcripción viajan como datos delimitados. El tutor no tiene acceso a red, cuentas ni acciones externas.

### Cómo funciona la voz

1. **Respuesta libre, hasta 45 segundos.** Se transcribe y se evalúan ideas y lenguaje. No se muestran juicios de pronunciación.
2. **Frase conocida, hasta 30 segundos.** Se compara el audio con un texto que el usuario ya aprobó. Aquí se evalúa la pronunciación.

Esta división coincide con los límites de la API REST: 60 segundos para audio corto y 30 para pronunciación **[Comprobado]**.

La pantalla usa tres estados: **se entendió**, **practica esta palabra** y **no pudimos medir**. No muestra porcentajes. El tercero aparece con ruido, silencio o un texto reconocido muy distinto. Microsoft indica que la evaluación depende del reconocimiento, que la puntuación refleja similitud con hablantes nativos y que los umbrales deben ajustarse a cada caso **[Comprobado]**. El objetivo declarado es ser entendido, no perder el acento.

## 7. Modelo y voz

### Tutor: Amazon Nova 2 Lite, con prueba de entrada

Mantengo la recomendación previa por costo e integración con Amplify, sujeta a estos datos **[Comprobado]**:

- La ficha declara que no admite salidas estructuradas. Sí admite llamada a herramientas. Propongo usarla con un esquema, validar en la app, reintentar una vez y, si falla, mostrar una práctica básica sin análisis.
- La ficha indica «EOL no sooner than: Dec 02, 2026», fecha ya pasada, y «Model EOL date: N/A». No anuncia un retiro, pero conviene revisarla antes de fijar el modelo y otra vez antes de entregar.
- El modelo debe cambiarse con configuración.

**Prueba de entrada [Pendiente]:** 20 casos ficticios con frases de principiantes, incluidos hechos ausentes, español mezclado e instrucciones maliciosas en una vacante. Se acepta con cero hechos inventados en frases mostradas, al menos 18 formatos válidos tras un reintento y al menos 17 juicios de ideas iguales a los del autor. Si no pasa, se prueba otro modelo de Bedrock con los mismos casos y se revisa el costo.

### Voz: Azure Speech, tratado como dos preguntas separadas

| Pregunta | Estado |
| --- | --- |
| ¿Puede hacerlo técnicamente? | Probable. Ofrece puntuación por palabra y fonema en `en-US` y texto de referencia **[Comprobado]**. Falta probar acento hispano, ruido y la cuenta del autor. |
| ¿Lo admite el concurso? | Sin confirmación. Una búsqueda por términos en el texto de reglas no halló una prohibición ni una autorización de servicios que no son de AWS. No es un dictamen. |

Nova no recibe audio y una transcripción no permite medir pronunciación. Tampoco lo hace la confianza de un transcriptor. Por eso no propongo Amazon Transcribe como sustituto equivalente.

**Regla de decisión [Propuesta]:**

- Hasta el 4 de enero: preguntar a los organizadores y guardar la respuesta.
- Si prohíben Azure: cambiar al plan B y aceptar por escrito que la primera versión no corrige pronunciación.
- Si no contestan: el autor decide si asume el riesgo. Yo recomiendo continuar con Azure, declararlo en README y artículo, y permitir apagarlo por configuración.

**Plan B:** transcripción con un servicio de AWS, escuchar el ejemplo, escucharse y autoevaluarse. Mantiene hablar y repetir. **No cumple** la decisión del autor sobre corrección de pronunciación y exige otra integración.

### Audio de ejemplo

Propongo cambiar Polly por la síntesis del mismo recurso de Azure. En Gen 3, un servicio AWS sin integración propia, como Polly, exige pasar el entorno de permisos `scoped` a `full` **[Comprobado en la skill]**. Eso amplía permisos por una función secundaria. Si Azure no se usa, la voz del navegador es suficiente, aunque su calidad varía por dispositivo.

## 8. Arquitectura mínima

```text
Navegador (graba, convierte a WAV mono de 16 kHz, reproduce)
   |
Next.js en Amplify Gen 3 (sesión, límites, reglas, validación)
   |-- PostgreSQL con RLS: preparación, hechos, intentos, repasos, consumo
   |-- Bedrock: Nova 2 Lite
   |-- Azure Speech por HTTPS: transcripción, pronunciación, síntesis
```

- **El audio pasa por el servidor de la app.** La clave de Azure no llega al navegador y el límite se aplica antes de gastar. Un WAV de 45 segundos ocupa cerca de 1.4 MB y el cuerpo admite 6 MB **[Comprobado el límite]**.
- **El audio no se guarda.** Se procesa y se descarta en la app. El usuario puede escucharlo hasta cerrar la pantalla. No hace falta S3. El tratamiento por parte de Azure debe revisarse y explicarse.
- **Peticiones cortas.** Una función se corta a los 60 segundos **[Comprobado]**. Transcribir y analizar son dos llamadas separadas con estado visible.
- **Demo pública estática.** No consulta base de datos, Bedrock ni Azure.

| Dato | Contenido |
| --- | --- |
| `preparation` | Puesto, texto de vacante, requisitos extraídos |
| `fact` | Texto, origen (CV, respuesta), estado, fecha de confirmación |
| `question` | Tipo, texto, ideas objetivo, si ya fue vista |
| `attempt` | Pregunta, escalón, transcripción, si fue editada, ideas con cita, correcciones |
| `pronunciation_result` | Frase de referencia, palabras marcadas, calidad de la medición |
| `review_item` | Frase, intervalo, próxima fecha, último resultado |
| `usage` | Usuario, servicio, unidades reservadas y gastadas, día |

Todas las tablas privadas incluyen dueño, permisos y políticas RLS. El usuario no puede escribir en `usage` ni en resultados evaluados.

### Confirmado y pendiente

| Confirmado en documentación o entorno | Pendiente de prueba real |
| --- | --- |
| Skill v3, Node 24, Docker y CLI presentes | Reinicio del agente y evidencia de uso de la skill |
| Integración de Bedrock en Gen 3 | Acceso de la cuenta a Nova 2 Lite y su calidad |
| Límites de 60 s y 6 MB | Latencia del ciclo completo desplegado |
| API de pronunciación en `en-US` | Suscripción, región, cuota y precisión con acento hispano |
| Basic: 5 vCPU-horas mensuales, builds incluidos, y 100 BCU-horas por backend | Consumo real por build y por sesión |
| Registro con email sin verificación obligatoria | Flujo de cuenta y RLS desplegados |

## 9. Criterios observables

El MVP funciona cuando se puede demostrar, en la URL pública y con datos ficticios:

1. Una persona sin CV termina la primera sesión sin escribir en inglés.
2. Ninguna frase mostrada contiene una cifra, tecnología o resultado sin hecho confirmado, en los 20 casos de prueba.
3. Un intento A y otro B de la misma pregunta quedan guardados con su ayuda, y el progreso explica la diferencia.
4. Una pregunta no vista se responde con hechos anteriores. El resultado indica ideas comunicadas y ayuda.
5. En 10 frases grabadas, 5 claras y 5 con una palabra mal dicha a propósito, la app marca la palabra correcta en al menos 4 de 5 y no marca más de 1 de las claras.
6. Audio en silencio produce «no pudimos medir», nunca una crítica.
7. Un intento con ideas ausentes nunca lleva a otro con menos ayuda, dos seguidos devuelven un escalón y un repaso fallado vuelve al día siguiente.
8. Dos usuarios no pueden leer sus datos entre sí.
9. Al alcanzar el límite, la app lo explica, no llama al proveedor y la demo sigue disponible.
10. El recorrido se completa en móvil, con teclado y sin micrófono mediante texto.
11. El resultado de cada turno llega en menos de 15 segundos en 9 de 10 intentos.

Los umbrales de 2, 5 y 11 son iniciales y deben ajustarse con la primera prueba.

**Prueba con personas [Propuesta]:** de tres a cinco hispanohablantes de TI con inglés básico, dos sesiones separadas por al menos dos días. Registrar si terminan, ayuda usada, ideas en la pregunta nueva y dónde se bloquean. Con ese tamaño se pueden contar observaciones, no demostrar eficacia general. Es la evidencia mínima para sostener `#social-good`, categoría que pide una mejora medible para comunidades desatendidas.

## 10. Plan por hitos

Las fechas son objetivos calculados desde la entrega. Dependen de las horas disponibles del autor (pregunta 7).

| Hito | Fecha | Resultado verificable | Decisión previa |
| --- | --- | --- | --- |
| 0. Dudas caras | 2 ene | Diez audios evaluados en Azure, 20 casos en Nova, evidencia de la skill, consulta enviada a organizadores | Preguntas 1 y 2 |
| 1. Primera entrega | 5 ene | Tramo vertical desplegado en `preview` | Proveedor de voz, el 4 ene |
| 2. Mi experiencia | 8 ene | Cuenta, vacante o puesto, hechos confirmados, límites y RLS | Preguntas 3, 4 y 5 |
| 3. Aprender y volver | 11 ene | Escalones, repaso, pregunta nueva, progreso y primera prueba con personas | Pregunta 6 |
| 4. Cierre | 13 ene | Alcance congelado, demo pública, repo público con licencia, producción | Pregunta 8 y licencia |
| 5. Entrega | 14 ene | Video, artículo y envío | Aprobación del autor |
| Reserva | 15 ene | Solo correcciones. Cierre a las 23:59 PST | |

**Camino crítico:** acceso a Azure, prueba de voz, tramo vertical, límites de consumo, despliegue de producción y video. El registro, el diseño visual y el texto del artículo pueden avanzar en paralelo.

Para reunir dos sesiones por persona antes de grabar el video, los participantes deben estar acordados antes del 8 de enero y empezar, como tarde, el 11.

### Primera entrega verificable

**Caso fijo:** Mariana, sus tres hechos y la pregunta "Tell me about a problem you solved".

**Incluye:** ejemplo audible, respuesta grabada en escalón A, transcripción editable, ideas con cita, una corrección, frase de pronunciación, segundo intento en B y comparación final.

**No incluye:** cuenta, base de datos, vacante real ni repaso.

**Se acepta si:**

- El autor completa el recorrido desde un teléfono y un portátil en la URL de `preview`.
- Un intento que omite el resultado muestra esa idea como ausente.
- Una palabra mal pronunciada a propósito aparece marcada, y el silencio no.
- Con Azure desconectado aparece un mensaje claro y se puede continuar por texto.
- El registro muestra duración de audio, tokens, latencia y costo estimado del recorrido.

La URL de `preview` es pública por defecto **[Comprobado]**. Antes de activar proveedores se necesita control de acceso o un tope total de llamadas.

Esta entrega responde a la duda principal: si la corrección resulta útil y creíble para una persona con inglés básico. Si no lo es, añadir cuentas y repasos no la arregla.

## 11. Costos y acceso de jueces

### Estimación por sesión

Supuestos: 8 llamadas al tutor de 3,000 tokens de entrada y 600 de salida, más 4 minutos de audio.

| Servicio | Tarifa usada | Por sesión |
| --- | --- | --- |
| Nova 2 Lite | USD 0.33 y 2.75 por millón de tokens, de agregadores | cerca de 0.02 |
| Azure Speech | USD 1.32 por hora, respuesta no oficial en un foro de Microsoft | cerca de 0.09 |
| **Total** | Sin síntesis, impuestos ni reintentos | **cerca de 0.11** |

No pude leer precios oficiales en dólares. Hay que verificarlos en las calculadoras antes de fijar el tope. La capa gratuita de Azure publica 5 horas mensuales de transcripción en tiempo real, unas 75 sesiones con este supuesto. No confirma de forma explícita que cubra la pronunciación.

### Límites propuestos

- Tope total de USD 25 hasta el 12 de febrero: 5 para desarrollo y 20 para uso público, unas 180 sesiones. **Pendiente de aprobación.** Supera en 5 la estimación preliminar.
- Dos sesiones diarias por usuario y USD 2 diarios para toda la app.
- La app reserva el costo máximo antes de llamar y ajusta después. Las alertas del proveedor son un aviso, no un corte.

### Tres maneras de evaluar

1. **Demo sin cuenta:** recorrido interactivo de Mariana con resultados grabados y rotulados como ejemplo. Funciona para el sistema de IA y para quien no use micrófono.
2. **Cuenta abierta:** email y contraseña, sin verificación, con sesión real limitada.
3. **Invitado con un clic, opcional:** cuenta temporal con datos ficticios y límite propio. La skill no lista acceso anónimo. Habría que crear el usuario desde el servidor.

No propongo publicar una cuenta compartida: cualquiera podría leer o alterar lo que otro evaluador escriba.

## 12. Riesgos

| Riesgo | Señal | Resolución |
| --- | --- | --- |
| Azure for Students no se aprueba | Sin recurso activo el 2 ene | Suscripción de pago por uso con tope, si el autor la autoriza. Si no, plan B. |
| Azure no es admitido | Respuesta negativa | Plan B y decisión explícita sobre el alcance perdido. |
| La pronunciación marca errores falsos | Falla el criterio 5 | Subir umbrales, marcar una sola palabra y usar «no pudimos medir». |
| El tutor inventa logros | Aparece un dato sin hecho | Descartar la frase, corregir el caso y repetir la prueba completa. |
| Se agota el cómputo de Amplify | 5 vCPU-horas mensuales compartidas con builds. Al agotarse se detiene el servidor y se bloquean builds. | Compilar en local, agrupar despliegues y vigilar consumo desde el hito 1. |
| El backend se pausa | Siete días sin actividad. No vuelve solo. | Entrar cada dos días hasta el 12 feb. Tener a mano `aws amplifygen3 backend resume`. |
| Un monitor consume la base de datos | El backend se duerme a los 5 minutos y Basic da 100 BCU-horas. Sondeos continuos podrían agotarlas y pausarlo. | Monitorizar solo la portada estática. Una comprobación completa cada dos días. |
| La sesión de AWS vence | Error de credenciales | Renovar con `aws login` antes de cada despliegue y ensayar el 13 ene. La app publicada usa su propio rol y no depende de esa sesión. |
| Un evaluador agota el presupuesto | Se alcanza el límite diario | La demo sigue activa y el límite se reinicia al día siguiente. |
| Permiso de micrófono denegado | Error del navegador | Instrucción breve en español y alternativa escrita. |

**Calendario posterior:** los evaluadores trabajan entre el 18 de enero y la semana del 8 de febrero. Los finalistas tienen una semana de revisiones, la del 1 de febrero. Conviene reservar tiempo del autor y evitar cambios no necesarios en producción fuera de ella.

## 13. Preguntas al autor

### Bloquean el trabajo

**1. Si los organizadores no responden sobre Azure antes del 4 de enero, ¿qué hacemos?**
a) Continuar con Azure y declararlo. b) Usar solo AWS sin corrección de pronunciación.
*Recomiendo a.* Conserva tu requisito. Asumes un riesgo de elegibilidad que no puedo descartar.

**2. ¿Autorizas USD 25 en total y una suscripción de Azure de pago por uso si la de estudiante no llega?**
a) Sí. b) Otro tope. c) Solo capas gratuitas.
*Recomiendo a.* Con c, la voz depende de una cuota cuya cobertura de pronunciación no está confirmada.

**3. ¿Quién es la persona menos preparada que debe terminar la primera sesión?**
a) Lee frases simples y casi no habla. b) No lee inglés. c) Ya conversa y quiere pulir.
*Recomiendo a.* Define frases, pruebas y textos. Con b hay que añadir enseñanza inicial que no cabe en el plazo. No bloquea los hitos 0 y 1, sí el 2.

### Tienen valor predeterminado

**4. ¿Qué puede hacer un evaluador sin crear cuenta?**
a) Demo con ejemplos y cuenta abierta para voz real. b) Voz real de invitado con un clic.
*Por defecto, a.* Con b hay menos fricción, más trabajo y más exposición a consumo.

**5. ¿Basta con pegar el CV como texto?**
a) Sí, y PDF si sobra tiempo. b) El PDF es indispensable.
*Por defecto, a.* Con b hay que recortar otra función del hito 2, probablemente el tercer tipo de pregunta.

**6. ¿Prefieres tres tipos de pregunta o uno más profundo?**
a) Tres con el mismo motor. b) Solo explicar un proyecto, con más variantes.
*Por defecto, a.* Si el hito 1 se retrasa, cambio a dos: presentarse y explicar un proyecto.

**7. ¿Cuántas horas diarias tienes y puedes conseguir de tres a cinco personas para probar?**
*Por defecto, planifico con tres horas diarias y tres personas.* Con menos horas aplico el orden de recorte. Sin personas, el artículo no podrá afirmar mejoras y `#social-good` queda más débil. La alternativa sería `#commercial-potential`.

**8. ¿Qué nombre y tono visual quieres?**
a) Mantener *Solutions Cards* con estilo sobrio. b) Un nombre que comunique hablar inglés en TI.
*Por defecto, a hasta el 11 de enero.* Me inclino por b para la presentación pública, porque el nombre actual sugiere tarjetas y no voz. Cambiarlo más tarde obliga a rehacer el video.

## 14. Supuestos y objeciones a la propuesta anterior

**Supuestos propios:** el usuario lee español con soltura, tiene navegador moderno y micrófono, practica `en-US` y aporta pocos hechos por sesión. El autor tiene 18 años o más y reside en un país admitido. Ninguno está confirmado.

**Objeciones:**

1. **«Diagnóstico» promete demasiado.** Tres tareas breves no estiman un nivel de inglés. Propongo llamarlo *punto de partida* y usarlo solo para elegir ayuda.
2. **Cuatro dimensiones a la vez abruman a un principiante.** Se analizan aparte y se muestran como máximo dos correcciones de lenguaje y una práctica de pronunciación.
3. **Bajar la ayuda dentro de una sesión no prueba aprendizaje.** Por eso separo práctica, pregunta nueva y recuerdo tras días reales.
4. **La prosodia no es necesaria.** Para inglés básico importa más que se entiendan las palabras clave.
5. **Polly parece la opción natural por ser de AWS, pero obliga a ampliar permisos.** El beneficio no lo justifica en este MVP.
6. **S3 no hace falta** si no se guarda audio ni archivo de CV.
7. **La certificación como expansión no debe influir en el modelo de datos ahora.** Basta con no cerrar la puerta.

## 15. Fuentes de esta revisión

Consultadas el 30 de diciembre de 2026:

- Skill `aws-amplify` v3 instalada: integraciones, límites de ejecución, autenticación y pausas.
- [Precios y límites de Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html).
- [Ficha de Nova 2 Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html).
- [Evaluación de pronunciación](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-pronunciation-assessment), [límites de la API REST](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short) y [nota de transparencia](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/speech-service/pronunciation-assessment/transparency-note-pronunciation-assessment).
- [Precios de Azure Speech](https://azure.microsoft.com/en-us/pricing/details/speech/), sin importes visibles, y [respuesta no oficial con una tarifa](https://learn.microsoft.com/en-us/answers/questions/5608069/pricing-and-usage-of-pronunciation-assessment-feat).
- [Tarifas de Nova 2 Lite en un agregador](https://pi.dev/models/amazon-bedrock/amazon-nova-2-lite-v1-0), no oficiales.
- [Presentación y reglas del concurso](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas?tab=rules).
