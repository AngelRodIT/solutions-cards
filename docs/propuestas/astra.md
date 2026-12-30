# Astra · Propuesta de MVP para Solutions-cards

30 de diciembre de 2026 · Para decisión del autor antes de implementar

**Promesa.** Convierte una experiencia real de TI en una respuesta oral en inglés que puedas explicar con menos ayuda y adaptar a otra pregunta de tu entrevista.

**Caso ficticio.** Ana se postula a soporte de aplicaciones. La vacante pide diagnóstico de incidentes. Ana cuenta que revisó registros, detectó una configuración incorrecta y avisó al responsable. Confirma que otra persona aplicó el cambio. Practica «I checked the logs and reported a configuration error». El tutor no le atribuye la reparación ni minutos de ahorro. Al día siguiente debe explicar cómo identificó el problema.

**Recomendación.** Entregar una preparación activa, una historia y una habilidad completa, explicar una intervención propia en un proyecto o incidente. La oportunidad determina qué detalle practicar. La historia puede ser de trabajo, estudios o práctica personal, siempre identificada como tal. Este alcance sirve a distintas especialidades de TI y permite comprobar aprendizaje antes de multiplicar contenidos.

## Qué sabemos y qué falta

- **Decidido por el autor.** Español e inglés, TI sin restringir especialidad, adaptación a oportunidad y experiencia, ayuda decreciente, voz con corrección de pronunciación, avance medible y desarrollo original. Se conserva Amplify Gen 3 Basic para el concurso. No se reutiliza código de TechCards SRS.
- **Observado localmente.** En main, revisión b4f7f74, Git sigue el README y el icono. El README modificado, los documentos de partida y mise.toml están en el espacio de trabajo. Se fija Node 24.24.0. No encontré aplicación, manifiesto de dependencias, esquema ni licencia. Están presentes la skill aws-amplify y los registros locales de instalación y acceso histórico.
- **Antecedentes, sin revalidación remota.** Según el [contexto del proyecto](../contexto-proyecto.md), el repositorio era privado, el listado de apps en us-east-1 estaba vacío y después venció la sesión AWS. No consulté cuentas. Se desconoce el estado actual de recursos, permisos, créditos y visibilidad. La prueba de Nova y la autorización específica de Azure siguen pendientes.
- **Supuestos de planificación.** Una persona dedicada, decisiones iniciales antes del 2 de enero y ejemplos ficticios disponibles. Las fechas son metas de trabajo. Las restricciones del concurso y del entorno proceden del contexto y deben cotejarse antes de publicar.

## Primera sesión de 8 a 12 minutos

1. **Elegir objetivo.** Desde inicio se puede probar el caso de Ana o iniciar sesión. Para una preparación personal basta un puesto escrito o una vacante pegada. El usuario elige una competencia sugerida y puede corregirla. Se ofrece pegar un extracto del CV sin datos de contacto.
2. **Recuperar una historia.** Sin CV, preguntar en español qué pasó, qué hizo personalmente y cómo supo qué ocurrió después. Si falta el resultado, aceptar «no lo sé». Mostrar por separado los requisitos del puesto y los hechos propuestos con su fragmento de origen. Permitir editar, confirmar o descartar. Si falta una acción propia, pedir otra experiencia o pasar al ejemplo ficticio sin otorgar progreso personal.
3. **Calibrar la ayuda.** Pedir permiso al pulsar grabar, comprobar reproducción y proponer «Tell me about a problem you worked on». Dar hasta 45 segundos y un botón «Necesito ayuda». Si puede expresar situación y acción, continuar sin pistas. Si expresa solo una, ofrecer palabras clave. Si pide empezar desde cero, construir una frase breve con él en español e inglés. Un fallo de micrófono o reconocimiento deja el diagnóstico pendiente.
4. **Responder y escuchar.** Mostrar la ayuda elegida, grabar por turnos, reproducir localmente y revisar la transcripción. El usuario puede corregir el texto reconocido. Distinguir el texto editado de lo que se oyó. Priorizar una corrección de contenido o idioma y otra de pronunciación.
5. **Practicar un fragmento.** Seleccionar entre 5 y 15 segundos de texto confirmado, por ejemplo «I checked the logs». Grabar su lectura, localizar una palabra con evidencia acústica utilizable, ofrecer una indicación breve en español y repetir. Si la señal es dudosa, pedir otra toma sin marcar error. Después retirar una ayuda e intentar de nuevo la respuesta completa.
6. **Cerrar con un plan.** Mostrar qué pudo decir, qué apoyo usó y qué debe recuperar mañana. Al volver, intentar primero sin ver la respuesta anterior y después contestar una pregunta inédita como «What evidence helped you identify the cause?». Ofrecer una variante inmediata para la demo, etiquetada como práctica del mismo día.

Un principiante termina con una frase propia grabada, una repetición y una próxima tarea, aunque aún necesite el modelo completo. Puede repetir con más apoyo sin perder su historial. La vista de progreso admite «todavía sin evidencia suficiente».

## Alcance y recortes

| Prioridad | Contenido |
| --- | --- |
| Imprescindible | Demo pública ficticia, preparación personal autenticada, texto pegado o puesto libre, confirmación, diagnóstico breve, dos intentos orales, ejercicio acústico guiado, repaso al abrir y pregunta nueva. Integrar diagnóstico y progreso en la práctica diaria. |
| Si sobra tiempo tras verificar el recorrido | Audio modelo con Polly, una segunda historia, presentación personal y justificación de decisiones como ejercicios independientes, en ese orden. |
| Fuera de esta edición | PDF y OCR, lectura de enlaces, archivo histórico de audios, entrevista en tiempo real, notificaciones, certificaciones, clasificación global de inglés, búsqueda y envío de candidaturas. |

**Objeción al alcance anterior.** Tres habilidades y seis pantallas independientes multiplican las pruebas sin resolver la incertidumbre principal, que es obtener una corrección oral útil. Admitir CV como texto conserva esa entrada. Aplazar PDF evita extracción y custodia de archivos. Limitar la pronunciación a lectura guiada deja sin diagnóstico acústico la respuesta libre. Si el autor exige ese diagnóstico en conversación espontánea, habrá que revisar el plazo y probarlo aparte.

## Arquitectura y responsabilidades

Propuesta a validar sobre Next.js 16.2 o posterior, TypeScript y Node 24. Un cliente web y un servidor en Amplify Gen 3 Basic, con autenticación y PostgreSQL previstos por el proyecto. Una petición por turno. El cliente captura y reproduce audio, enseña pistas y muestra el resultado. El servidor verifica identidad y propiedad, limita consumo, llama a proveedores y guarda resultados. El repaso se calcula al abrir la sesión. No depende de tareas programadas, WebSockets, Python ni almacenamiento de archivos.

| Actor | Qué puede decidir |
| --- | --- |
| Usuario | Objetivo, hechos, autoría individual o de equipo, tecnologías, resultados y cifras. Confirma el resumen antes de practicar y decide si permite procesar su voz. |
| Tutor | Propone una competencia, pregunta por lagunas, redacta con hechos confirmados, explica una corrección y propone una pregunta desde otro ángulo. Devuelve identificadores de hechos y evidencia textual por criterio. |
| Aplicación | Selecciona hechos permitidos, valida formato, referencias, longitudes y valores, controla ayuda, evaluación comparable, fechas, permisos, retención y gasto. Rechaza referencias desconocidas y exige confirmación de cualquier afirmación nueva. |

**Tutor de texto.** Probar primero Nova 2 Lite mediante Bedrock y la integración prevista de Amplify. Encaja en turnos bilingües cortos. No recibe audio. La prueba real debe cubrir acceso desde la cuenta, ruta regional permitida, latencia, costo y calidad. No asumir formato garantizado. Tratar vacante, CV y transcripción como datos sin autoridad sobre las instrucciones. Si la respuesta no valida, usar una plantilla con hechos confirmados o pedir aclaración. No ejecutar herramientas a petición del texto.

**Prueba pendiente de Nova.** Revisar manualmente diez casos ficticios de distintas áreas, incluidos un principiante, un CV ausente, atribución ambigua, cifras ausentes e instrucciones incrustadas. Exigir cero hechos inventados mostrados como propios, rechazo de instrucciones incrustadas y al menos ocho casos con una respuesta útil y válida al primer intento. Registrar duración y consumo por turno. Si falla, reducir generación a reformular una frase y elegir preguntas de un banco revisado. Si tampoco hay acceso, conservar plantillas y declarar la limitación de personalización.

**Voz.** Azure Speech es candidato para transcribir respuesta libre y evaluar un fragmento contra texto conocido. Su autorización específica para el concurso está pendiente. Una cuenta, un crédito o una llamada exitosa no resuelven esa cuestión. Antes de usarlo en la entrega, exigir aclaración escrita favorable y verificar suscripción, región, costo, formatos del navegador y tratamiento de datos. Probar con grabaciones consentidas de guiones ficticios, incluyendo habla clara, ruido, silencio y una omisión deliberada. Comprobar con una persona bilingüe que la indicación corresponde a lo escuchado y que el sistema se abstiene ante evidencia insuficiente. No mostrar prosodia ni detalle fonético sin validación.

**Decisión el 3 de enero.** Sin autorización o sin prueba técnica satisfactoria, excluir Azure del concurso. Solo sustituirlo por una alternativa autorizada que supere la misma prueba dentro del plazo. En otro caso, proponer escucha comparada y guía de articulación revisada por una persona, con autoevaluación explícita. Sin transcriptor disponible, pedir al usuario escribir lo que dijo y limitar la evaluación al texto. Esto incumple la corrección automática individual de pronunciación y requiere aceptación expresa del recorte o aplazar la entrega completa. Polly solo serviría como ejemplo de audio.

### Datos mínimos y límites de confianza

| Registro | Campos y uso |
| --- | --- |
| Preparación | Propietario, objetivo resumido, competencia, zona horaria y fecha. Evitar guardar vacante y CV completos. |
| Hecho | Preparación, texto mínimo, tipo de fuente, extracto breve aprobado, estado y versión. Si cambia, regenerar ayudas y separar comparaciones anteriores. |
| Pregunta | Preparación, habilidad, intención, texto, hechos y versión utilizados. Registrar si ya fue vista y si es práctica o transferencia. |
| Intento | Pregunta, fecha, tipo libre o lectura, máxima ayuda vista, texto revisado y marca de edición, criterios con evidencia, versión de rúbrica y estado de audio. Para lectura, guardar referencia, palabra y observación válida, sin audio. |
| Repaso | Preparación, dificultad concreta, intervalo, vencimiento local y último intento aplicado. |
| Consumo | Identificador único de operación, usuario, periodo, proveedor, unidades reservadas y reales, estado y costo estimado. Sin texto ni grabación. |

Derivar el propietario de la sesión. Aplicar RLS por propietario también en registros hijos y comprobar vínculos entre padres e hijos. Solo el servidor modifica consumo y progreso. Probar que dos cuentas no pueden cruzar lecturas, escrituras ni borrados. Al eliminar la preparación, eliminar sus datos dependientes. Conservar únicamente contabilidad mínima desvinculada cuando sea necesaria para el límite global.

Procesar entradas originales y audio en memoria durante el turno, descartar al terminar y excluirlos de registros. Mostrar qué datos salen a cada proveedor antes del envío. Comprobar retención externa y posible procesamiento entre regiones estadounidenses antes de usar datos reales. Validar tamaño y tiempo de petición con una grabación móvil de 45 segundos. Si excede límites, acortar turnos antes de añadir almacenamiento. No incluir secretos en cliente, repositorio o demo.

## Cómo evaluar sin confundir práctica con aprendizaje

**Ayuda observable.** A2 muestra frase modelo y explicación en español. A1 solo tres palabras clave. A0 solo la pregunta en inglés. Registrar la mayor ayuda abierta durante cada intento, aunque luego se oculte. Si expresa situación y acción propia comprensibles, ofrecer bajar un paso. Si se bloquea, recuperar un paso a petición. Son apoyos de la tarea, sin equivalencia oficial de idioma.

| Dimensión | Evidencia que se muestra |
| --- | --- |
| Contenido técnico | Identifica su acción y la relaciona con un hecho confirmado. Marcar contradicciones para revisión, sin certificar exactitud técnica externa. |
| Estructura | Se distinguen problema y acción. Pedir resultado solo cuando exista y sea pertinente. |
| Inglés | La idea se entiende en inglés. Citar el fragmento y una mejora de vocabulario o gramática que preserve el sentido. |
| Pronunciación | Comparar únicamente lecturas válidas de la misma frase con igual configuración. Mostrar la palabra y la observación del análisis de audio por separado. |

Cada criterio admite logrado, por practicar o sin evidencia. Una transcripción editada permite orientar la redacción y queda fuera de los indicadores de desempeño oral autónomo. Sin audio evaluable no se infiere pronunciación. No sumar las cuatro dimensiones.

- **Menor dependencia.** Para la misma pregunta, historia y rúbrica, mostrar «mantuviste situación y acción al pasar de A2 a A1» si ambas respuestas cumplen también comprensibilidad. Informar por separado de mejoras de contenido a igual ayuda. Nunca restar puntuaciones de intentos con ayudas distintas.
- **Retención.** Al siguiente día local, antes de mostrar pistas, comprobar si recupera la idea a A0. Tras éxito autónomo pasar de 1 a 3 y luego a 7 días. Ante fallo o ayuda, volver a 1 día. Un error del servicio no cambia la fecha. Repetir hoy no adelanta el calendario.
- **Transferencia.** Elegir una intención aún no vista que pueda responderse con los mismos hechos. Para Ana se exige mencionar los registros y relacionarlos con la configuración, en inglés y a A0. Si necesita pistas, registrar «con ayuda» y reservar otra variante para la siguiente prueba. Si faltan hechos, preguntar antes de evaluar.
- **Indicadores.** Mostrar intentos autónomos logrados sobre válidos, repasos recuperados sobre vencidos intentados y preguntas nuevas resueltas sobre intentadas, con fechas y tamaños de muestra. Un caso de demo ilustra el mecanismo. Solo observaciones reales en días distintos permiten hablar de retención.

## Primera entrega verificable y calendario

**Primera entrega propuesta para el 2 de enero, tras aprobar el alcance.** Un recorrido local con datos ficticios, respuestas de proveedor simuladas y reloj de prueba, identificados en pantalla. Debe poder verificarse sin cuenta cloud. Esta propuesta no incluye su implementación.

1. Introducir «soporte de aplicaciones» sin CV, confirmar la acción de Ana y rechazar que ella reparó el sistema. Comprobar que la frase ofrecida respeta esa corrección.
2. Grabar y reproducir dos intentos, primero en A2 y luego en A1. Comprobar que abrir el modelo durante A1 registra A2. Simular audio inválido y verificar que no aparece corrección ni penalización.
3. Reabrir el caso con el reloj al día siguiente. Ver el repaso sin pistas y una pregunta de intención distinta. Reenviar el mismo intento y comprobar que el intervalo cambia una sola vez. Los datos simulados quedan fuera de métricas reales.

| Fecha | Decisión necesaria al entrar | Salida comprobable |
| --- | --- | --- |
| 30 dic–2 ene | Aprobar alcance y criterio de voz. Antes de programar, verificar reinicio, carga y uso documentado de la skill de Amplify. | Primera entrega local. En paralelo, solicitar aclaración de Azure y preparar casos de prueba. |
| 2–3 ene | Autorizar gasto y tratamiento de datos de prueba. Renovar acceso AWS por navegador si hace falta. | Verificar identidad, región, inventario y acceso efectivo a Nova. Resolver voz por las dos condiciones anteriores. Registrar costos y tiempos. |
| 4–7 ene | Elegir proveedores viables, modo de acceso y límites. | Integrar autenticación, RLS, turnos y reservas de consumo. Probar dos usuarios, fallos de red, doble envío y borrado. |
| 8–10 ene | Acordar rúbrica y ejemplos aceptables. | Ejecutar recorrido en móvil y escritorio, con un principiante y otro usuario de TI si están disponibles. Volver al día siguiente. Registrar fallos y muestras, sin extrapolar impacto. |
| 11–12 ene | Congelar funciones y aprobar datos públicos. | Verificar demo sin sesión, práctica real autenticada, presupuesto agotado y recuperación tras pausa. Preparar material de entrega. |
| 13–14 ene | Confirmar elegibilidad personal, categoría, derechos, licencia y publicación. | Publicar y comprobar desde fuera de la cuenta del autor. Reservar el 15 para contingencias antes de las 23:59 PST. |
| Hasta el 12 feb inclusive | Asignar responsable de continuidad y gasto. | Comprobar manualmente cada tres días inicio, backend, acceso y saldo. Registrar incidencias y recuperación. |

**Camino crítico.** La decisión sobre voz y las pruebas de acceso condicionan la integración. Esta debe estar lista el 7 para medir al menos un retorno real antes de cerrar funciones. El calendario es viable para una sola historia si esas pruebas terminan a tiempo. Si se retrasan, eliminar primero las ampliaciones y reducir generación libre. Si el 7 falta la corrección obligatoria y el autor rechaza el recorte, declarar inviable el alcance completo en plazo.

## Operación y entrega pública

- **Jueces humanos y automatizados.** Ruta pública sin login, micrófono ni llamadas pagadas. Permite elegir ayuda, escuchar muestras propias autorizadas, consultar evidencia y recorrer un repaso ficticio claramente rotulado. Explicar en la portada cómo crear una cuenta para probar la voz real. Verificar registro desde sesión limpia y ofrecer texto accesible si se deniega el micrófono. La demo por sí sola no demuestra que la integración esté activa.
- **Gasto.** USD 20 es una propuesta pendiente para todo el periodo, sin contar con créditos. Reservar inicialmente 25 % para evaluación posterior al envío. Como límite inicial por cuenta y día, una sesión de cuatro turnos de texto y 150 segundos de audio. Recalcular tras medir el costo máximo por sesión, incluidos tokens, segundos y otros cargos. Antes de cada llamada reservar atómicamente su máximo contra topes por cuenta y global, limitar también solicitudes por origen y conciliar después. Si falta tarifa fiable, saldo o estado de una llamada, bloquear nuevos cargos dudosos. Mantener demo y repasos guardados. Vigilar facturación externa, pues el contador interno no garantiza el total de la factura.
- **Acceso e inactividad.** Si caduca AWS, renovar por navegador manual y repetir identidad y prueba mínima sin claves estáticas. Separar esa sesión de los permisos del servicio desplegado. Ante la pausa de Basic tras siete días indicada en el contexto, comprobar una operación real del backend en cada revisión, reactivar si procede y verificar de nuevo. No depender del navegador automatizado.
- **Concurso.** Según el contexto, documentar instalación y uso de la skill, hacer públicos app y repositorio, revisar secretos, incluir README y licencia OSI aprobada. Artículo de más de 500 palabras con categoría, costos y enlaces. Proponer #social-good solo si se sustenta la barrera de acceso y se distingue evidencia de intención. Video de menos de tres minutos con mención oral del concurso, descripción que empiece con #AWSAmplifyCompetition y materiales con derechos suficientes. Revisar las [reglas](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas?tab=rules) al cerrar la entrega.

## Ocho decisiones para el autor, en orden

Las tres primeras determinan alcance y viabilidad. Las restantes admiten avanzar con el valor propuesto hasta el hito indicado.

| Prioridad y momento | Pregunta | Recomendación y efecto |
| --- | --- | --- |
| 1 · Bloquea cierre de voz | ¿Basta corregir una palabra en lectura guiada o debe evaluarse también el habla libre? | Lectura guiada con evidencia acústica y repetición. Acota la validación y deja libre la respuesta de entrevista. |
| 2 · Bloquea alternativa del 3 ene | Si Azure sigue sin autorización y no hay sustituto probado, ¿aceptas presentar autoevaluación guiada o prefieres aplazar la versión completa? | Presentar la versión reducida solo con tu aceptación expresa y declarar la función pendiente. |
| 3 · Bloquea llamadas pagadas | ¿Autorizas USD 20 hasta el 12 de febrero, otro máximo o cero gasto? | USD 20 con reserva del 25 %. Hasta decidir, solo simulaciones sin costo. |
| 4 · Antes del recorrido local | ¿Priorizamos una historia con pregunta nueva o las tres habilidades desde el inicio? | Una historia. Permite probar reducción de ayuda y transferencia con tiempo para corregir fallos. |
| 5 · Antes de integrar datos | ¿Aceptamos CV pegado y relato sin CV o es indispensable importar PDF? | Texto y relato. Evita archivos persistentes y facilita revisar hechos. |
| 6 · Antes de integrar acceso | ¿Demo pública guiada y práctica real con cuenta o también voz anónima? | Demo abierta y voz con cuenta. Reduce abuso y separa datos personales. |
| 7 · Antes del piloto | ¿Qué cuenta como éxito inicial, una frase propia con menos ayuda o una explicación completa sin pistas? | Una frase comprensible con situación y acción, manteniendo el sentido con menos ayuda. Medir autonomía aparte. |
| 8 · Antes de publicar | ¿Conservamos Solutions-cards con interfaz sobria en español y práctica en inglés o tienes otro nombre y estilo? | Mantener nombre provisional, una acción principal por turno y pistas que puedan ocultarse. Evita retrasar las pruebas por identidad visual. |
