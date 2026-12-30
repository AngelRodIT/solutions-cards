# Preparación del MVP para decisión del autor

30 de diciembre de 2026. Síntesis de las propuestas solicitadas a Opus 5.6, Astra 6.3 y Agy Hydrogen, con esfuerzo Medium.

Estado: alcance funcional principal confirmado y desarrollo preparado. Azure está en standby hasta aprobar la cuenta y aclarar su uso en el concurso. El autor eligió PDF obligatorio, dos habilidades, usuario inicial, alcance de voz y un presupuesto máximo de USD 50. No hay código de aplicación ni recursos creados con esta preparación.

Para implementar las partes independientes de Azure, seguir [el plan de desarrollo](desarrollo/plan.md) y [la arquitectura](desarrollo/arquitectura.md). La voz sigue como requisito final, pero no bloquea el avance del recorrido por texto.

## Documentos de partida

- [Contexto y estado real](contexto-proyecto.md).
- [Encargo entregado a los agentes](handoff-propuestas.md).
- [Propuesta de Opus](propuestas/opus.md), centrada en producto y aprendizaje.
- [Propuesta de Astra](propuestas/astra.md), centrada en arquitectura y evaluación.
- [Propuesta de Hydrogen](propuestas/hydrogen.md), centrada en experiencia y demostración.

Las tres propuestas están terminadas. Los documentos individuales conservan recomendaciones distintas. Sus costos y fechas son supuestos de planificación, no resultados medidos ni decisiones del autor.

## Decisiones confirmadas el 30 de diciembre

- **D1, usuario inicial.** Puede leer frases cortas en inglés, pero se bloquea al hablar. La primera sesión debe ayudarle a expresar su experiencia sin exigir conversación fluida.
- **D2, voz.** La primera versión incluye pronunciación y entonación en frases guiadas, según las mediciones que validemos. Las respuestas libres reciben análisis de contenido e inglés. La evaluación acústica del habla espontánea queda fuera del requisito inicial.
- **D3, Azure.** Por instrucción posterior del autor, mantener la voz con Azure en standby hasta aprobar la cuenta y aclarar las reglas del concurso. Avanzar las partes independientes. No integrar, sustituir proveedor ni fabricar resultados de voz durante esta fase.
- **D4, presupuesto.** Máximo total de USD 50 para desarrollo, pruebas y operación hasta el 12 de febrero de 2027. Es un límite elegido por el autor, no una estimación de consumo. La respuesta no resolvió si se admite una suscripción Azure de pago por uso cuando Students no esté disponible.
- **D5, disponibilidad y pruebas.** El autor puede dedicar todo el tiempo necesario al proyecto y conseguir unas tres personas de TI con inglés básico para probar en días distintos. No se fija una cantidad numérica de horas ni se da por hecho que ya estén reclutadas.
- **D6, CV.** Subir PDF con texto seleccionable es indispensable desde la primera versión. Ante un escaneo sin texto, avisar y permitir cargar otro archivo. OCR queda fuera de v1. La entrada de texto o las preguntas sin CV pueden complementar la carga, pero no sustituirla.
- **D7, habilidades.** La primera versión cubre presentarse y explicar un proyecto. Justificar decisiones queda para después.
- **D8, acceso.** El autor aceptó el recorrido evaluable sin registro, mediante sesión de invitado con voz real y límites de consumo. El registro es opcional para conservar historial.

La fecha de revisión propuesta para Azure sigue siendo el 4 de enero de 2027, en la zona horaria del autor. Es una revisión de estado. No levanta el standby ni acepta una reducción del requisito de pronunciación. Las [condiciones de reactivación](desarrollo/plan.md#reactivación-de-la-voz) requieren evidencia de cuenta, elegibilidad y prueba técnica.

Mientras se espera, preparar el desarrollo del recorrido por texto, el PDF, los hechos confirmados, los estados de ayuda, los datos, los invitados y el repaso. Bedrock puede integrarse sin Azure tras verificar acceso y controles de consumo. Las respuestas simuladas sirven para desarrollo y ejemplos identificados. No demuestran integración real ni precisión de voz.

Antes de llamadas pagadas se necesitan tarifas oficiales, disponibilidad de cuenta, un costo máximo por operación y controles de consumo. El límite de USD 50 abarca todo el periodo. No se reinicia mensualmente. Un presupuesto en la app y las alertas del proveedor no garantizan por sí solos que la factura no lo supere.

## Producto que se busca construir

Un entrenador para personas de TI que hablan español y necesitan explicar su experiencia en inglés para una oportunidad laboral.

El sistema recupera hechos personales, ayuda a expresarlos, propone práctica oral y programa repasos. La vacante aporta contexto. La ayuda se reduce conforme el usuario puede responder. Una pregunta nueva comprueba que puede aplicar lo practicado.

El público sigue incluyendo distintas especialidades de TI. Acotar las primeras habilidades no significa limitarlo a un rol profesional.

## Base común de las propuestas

1. Admitir una vacante pegada o un puesto escrito y experiencia personal. Sin CV, recuperar una historia con preguntas en español.
2. Mostrar los hechos y permitir confirmarlos o corregirlos antes de generar respuestas personales.
3. Elegir la ayuda a partir de una tarea breve. No atribuir al usuario un nivel oficial de idioma.
4. Grabar una respuesta libre, permitir escucharla y revisar la transcripción.
5. Mostrar pocas correcciones que preserven el sentido y los hechos confirmados.
6. Practicar pronunciación mediante una frase conocida extraída de esa respuesta.
7. Reintentar con menos ayuda y plantear una pregunta de intención distinta.
8. Guardar el apoyo utilizado, los intentos y una próxima práctica. Medir retención después de días reales.

Las propuestas no sustituyen la evaluación acústica por la confianza de una transcripción. Un audio inválido debe producir un resultado sin evidencia, sin penalizar al usuario.

## Alcance de la primera versión

Entregar dos habilidades completas mediante el mismo motor: presentarse y explicar un proyecto. Se puede construir primero una historia técnica para verificar el recorrido, pero la entrega del MVP debe incluir ambas. Justificar decisiones queda fuera de esta edición.

Incluir selección y carga de CV en PDF, extracción de texto, revisión y confirmación de hechos. Mantener preguntas guiadas como alternativa para quien no tenga CV. El autor rechazó aplazar PDF o sustituir su carga por texto pegado.

Usar tres estados de apoyo con nombres claros: frase completa, palabras clave y sin pistas. Registrar la mayor ayuda vista en el intento. Estos nombres evitan confundir códigos internos con niveles de idioma.

En el MVP final, mantener voz por turnos y reproducción del intento actual. Procesar audio temporalmente, sujeto a verificar el tratamiento del proveedor. El autor confirmó pronunciación y entonación en frases guiadas. Durante el standby se continúa por texto y esos resultados permanecen ausentes. Una medición no válida debe informarse sin inventar resultados.

El recorrido evaluable final funciona como invitado, incluida voz real con límites una vez levantado el standby. El autor confirmó esta decisión. El registro es opcional para conservar historial. Durante el desarrollo independiente de Azure, la práctica es por texto y se identifica como tal. La [revisión de acceso de jueces](verificacion-acceso-jueces.md) distingue esta decisión de producto de una prohibición literal de login.

La categoría sugerida sigue siendo `#social-good`. Su argumento es reducir una barrera lingüística de acceso laboral. El artículo debe distinguir el objetivo social de los resultados efectivamente observados.

### Criterios de aceptación del modo invitado

1. La URL pública ofrece un botón «Probar sin cuenta». El recorrido no pide email, contraseña ni aprobación manual.
2. El invitado puede elegir un CV ficticio de ejemplo o cargar un PDF admitido, revisar los hechos y practicar las dos habilidades de v1.
3. El recorrido incluye grabación, análisis y corrección reales una vez integrados los proveedores. Los resultados precalculados se identifican como ejemplos.
4. Se puede terminar y consultar el resultado sin registrarse. La creación de cuenta se ofrece como opción para conservar historial.
5. Cada invitado tiene una sesión aislada. CV, hechos y transcripciones de una sesión no son accesibles desde otra. No se usan credenciales compartidas entre jueces.
6. El servidor aplica límites de duración de audio, turnos y consumo global dentro del máximo total de USD 50. Los valores concretos se fijan tras medir costos. Reiniciar una cookie no reinicia el presupuesto global.
7. Si se deniega el micrófono o se alcanza una cuota, se explica el estado y sigue disponible un ejemplo identificado y accesible por texto. No se presenta como una evaluación real del audio del usuario.

El mecanismo técnico de sesión y la retención de datos de invitados deben validarse al implementar. La decisión de acceso sin registro no elimina los controles de permisos ni modifica la espera acordada para Azure.

### Criterios de aceptación para el CV en PDF

Estos criterios concretan la función confirmada. El autor eligió PDF con texto seleccionable y aviso ante escaneados. Los límites de tamaño y páginas todavía deben definirse y verificarse:

1. El usuario selecciona un PDF y ve un estado de procesamiento y un resultado claro.
2. La app extrae texto de los PDF soportados y permite revisarlo y corregirlo antes de convertirlo en hechos personales.
3. El resumen conserva acciones, tecnologías y experiencia presentes en el documento. No añade logros ni atribuye al usuario el trabajo de otras personas.
4. Cada hecho conserva una referencia al fragmento de origen. Solo los hechos confirmados se usan para redactar respuestas personales.
5. Si el archivo está dañado, protegido, vacío o fuera de los límites admitidos, se explica el problema y se permite seleccionar otro archivo.
6. Un PDF escaneado sin texto no se interpreta como un CV sin experiencia. Mostrar que ese formato no se puede procesar en v1 y permitir cargar otro archivo. No aplicar OCR.
7. La arquitectura propuesta procesa el archivo temporalmente y conserva los hechos confirmados. No requiere guardar el PDF original para completar la práctica. Si se decide conservarlo, revisar almacenamiento, borrado y permisos.
8. Las pruebas usan CV ficticios, incluidos documentos de una y varias columnas. Si el orden extraído es incorrecto, el usuario puede corregirlo antes de confirmar hechos.

La extracción del PDF y el análisis por IA son operaciones distintas. Un fallo del parser no debe resolverse inventando contenido a partir del nombre del archivo.

## Diferencias que no debe resolver un agente por su cuenta

- **Amplitud de habilidades, resuelta.** Las recomendaciones distintas quedaron sustituidas por dos habilidades elegidas por el autor: presentarse y explicar un proyecto.
- **PDF, resuelto.** La carga es obligatoria para documentos con texto seleccionable. Ante escaneados, avisar y permitir cargar otro archivo. No se incluye OCR.
- **Azure en standby.** La instrucción más reciente del autor mantiene la integración detenida hasta resolver cuenta y reglas. La revisión propuesta del 4 de enero no la activa. Ninguna recomendación histórica de un agente sustituye esa instrucción.
- **Alternativa de voz.** Transcribe y Polly permiten transcribir y practicar con ejemplos. No sustituyen una evaluación fonética o prosódica equivalente. Adoptar solo esa alternativa cambia un requisito del autor.
- **Acceso de jueces, resuelto.** Tras la verificación, el autor aceptó invitado con voz real limitada y registro opcional. Es una decisión de producto, no una prohibición literal de login localizada en las reglas.
- **Presupuesto.** Las opciones anteriores de USD 20 o USD 25 quedaron sustituidas por el máximo de USD 50 elegido por el autor. La distribución entre pruebas y operación debe definirse con costos medidos y una reserva para la evaluación.
- **Primera entrega.** Astra empieza con un recorrido local simulado. Hydrogen prioriza integrar cuenta, datos y proveedores. Opus prioriza micrófono y corrección útil en preview antes de cuentas. Recomendación de integración: validar primero un turno real acotado y completar después el recorrido local. Las simulaciones siguen siendo útiles para probar fallos y reglas.

## Arquitectura mínima propuesta

El navegador captura y reproduce audio, muestra las pistas y permite revisar los hechos. El servidor Next.js verifica identidad y propiedad, limita operaciones, llama a proveedores y valida las respuestas. Amplify Gen 3 aporta el alojamiento y el backend previsto.

Bedrock y Nova 2 Lite siguen como candidato inicial del tutor. La elección depende de acceso real, calidad con español e inglés, fidelidad a los hechos y costo medido. Los tres modelos usados para estas propuestas son herramientas de diseño en T3, no proveedores aprobados para la aplicación.

Azure Speech sigue como candidato de pronunciación en standby. No instalar su SDK, pedir claves ni crear o invocar servicios Azure durante esta fase. Mantener un contrato de voz con estado explícito de espera. La síntesis de ejemplos con Polly o Azure no se activa como sustitución automática.

Los datos mínimos son preparación, hechos confirmados y su versión, preguntas vistas, intentos con apoyo utilizado, resultados con evidencia, repasos y consumo. Las políticas RLS deben proteger también las relaciones entre registros.

La importación del CV requiere un módulo de extracción que entregue texto y referencias de origen al flujo de confirmación. Se puede desarrollar con PDF ficticios mientras se resuelve Azure. Elegir y probar su ejecución en cliente o servidor antes de fijar librería y límites.

La app calcula repasos y progreso. El modelo propone lenguaje y preguntas. La app valida el resultado antes de usarlo. Confirmar hechos con el usuario reduce el riesgo de invención, pero no lo elimina por sí solo.

No se necesitan cron ni WebSockets para este recorrido. Si se elige una alternativa de transcripción que requiere archivos o streaming, revisar el transporte. No asumir que el modo batch funciona sin S3.

## Primera entrega verificable sin Azure

Usar un CV y una oportunidad ficticios para verificar las partes independientes:

1. La selección de un PDF admitido produce texto revisable y hechos que el usuario confirma.
2. El invitado practica presentarse o explicar un proyecto mediante texto, recibe revisión y reintenta con menos ayuda.
3. Una pregunta nueva usa los mismos hechos y el repaso guarda modalidad escrita y apoyo utilizado.
4. El tutor puede simularse en desarrollo con una indicación visible. Al integrar Bedrock, comprobar una llamada real y registrar consumo. Ninguna simulación se presenta como evaluación real.
5. La voz devuelve estado de standby sin llamadas Azure ni métricas acústicas. El recorrido puede terminar sin registro.

La prueba usa datos ficticios y debe caber en el máximo total de USD 50. Antes de Bedrock real, verificar cuenta, tarifas y reserva de consumo. La voz y su prueba real quedan en la [fase de reactivación](desarrollo/plan.md#reactivación-de-la-voz). Esta preparación no ejecutó las pruebas.

La meta sugerida es completar esta prueba entre el 2 y el 5 de enero. El autor confirmó disponibilidad amplia. La fecha todavía depende del acceso a cuentas y de las pruebas de los proveedores. Una integración inicial no elimina los riesgos de calidad, cuotas, aislamiento o operación pública.

## Hitos y evidencia de preparación

- **Decisiones iniciales.** D1, D2, D5, D6, D7 y D8 están resueltas en su alcance principal. D3 tiene dirección definida y fecha de revisión propuesta. D4 tiene monto definido y modalidad de Azure pendiente. Completar las condiciones de prueba. Registrar el reinicio y carga de la skill antes de programar la app.
- **Importación del CV.** Implementar y verificar la carga del PDF, texto revisable y hechos confirmados con datos ficticios. Este trabajo no depende de Azure.
- **Prueba real acotada.** Validar PDF y tutor de texto con formatos, latencia y consumo. La prueba de voz queda en standby hasta cumplir sus condiciones de reactivación.
- **Recorrido personal completo.** Integrar experiencia, ayuda, dos intentos, pronunciación y pregunta nueva. Completar tanto presentación personal como explicación de proyecto. Comprobar propiedad de datos y borrado con dos cuentas.
- **Retorno.** Acordar con las tres personas disponibles dos sesiones en días distintos, con el primer recorrido como objetivo antes del 11 de enero. Las pruebas con reloj adelantado se identifican como simulaciones.
- **Cierre funcional.** Reservar el 13 y el 14 de enero para demostración, artículo, video y verificación externa. Dejar el 15 como contingencia.
- **Continuidad.** Asignar comprobaciones manuales del backend, acceso y saldo hasta el 12 de febrero. Una sesión CLI vencida no equivale a una app desplegada caída.

El funcionamiento del MVP se demuestra cuando el usuario puede completar el recorrido, los resultados respetan los hechos, las métricas conservan el contexto de ayuda y los fallos no fabrican progreso. Mejorar no es una condición que todo usuario deba cumplir en cada sesión. La app debe poder registrar ausencia de mejora.

## Registro de ocho decisiones

Las respuestas del autor prevalecen sobre las recomendaciones de los agentes. Las decisiones pendientes se resuelven antes del hito al que afectan.

| ID | Información que falta | Recomendación para discutir | Qué cambia |
| --- | --- | --- | --- |
| D1 | Resuelta. Lee frases cortas y se bloquea al hablar. | Confirmado por el autor. | Material, instrucciones, ayuda y reclutamiento de pruebas. |
| D2 | Resuelta. Pronunciación y entonación en frases guiadas según mediciones validadas. Contenido e inglés en respuestas libres. | Confirmado por el autor. | Proveedor, mediciones, validación y promesa visible. |
| D3 | Confirmada. Azure en standby hasta aprobar cuenta y aclarar reglas. Avanzar partes independientes. | Revisión propuesta el 4 de enero, sin reactivación automática. | Desarrollo por texto y contratos de voz separados. |
| D4 | Monto confirmado: USD 50 totales hasta el 12 de febrero. Azure de pago por uso sigue pendiente. | Calcular consumo, controles y reserva dentro de ese máximo. | Pruebas pagadas, cuotas y continuidad. Los créditos no se dan por disponibles. |
| D5 | Resuelta. Disponibilidad amplia y posibilidad de reunir unas tres personas para pruebas. | Fijar sus fechas antes del 8 de enero. No asumir horas exactas ni participantes ya reclutados. | Calendario y evidencia de aprendizaje. |
| D6 | Resuelta. Subir PDF con texto seleccionable. Avisar ante escaneados y permitir otro archivo. | Sin OCR. Añadir extracción y revisión desde el primer recorrido. Definir límites de archivo. | Extracción, validación y pruebas de documentos. |
| D7 | Resuelta. Presentarse y explicar un proyecto. | Completar ambas con el mismo motor. Justificar decisiones queda para después. | Amplitud de contenido y pruebas. No restringe roles de TI. |
| D8 | Resuelta. El autor aceptó invitado con voz real limitada y registro opcional para conservar historial. | Verificar el recorrido completo sin registro, el aislamiento y las cuotas. | Acceso de jueces, privacidad y control de consumo. |

El nombre y la identidad visual pueden permanecer provisionales hasta preparar los entregables. Antes de publicar, decidir licencia OSI, visibilidad del repositorio, categoría y derechos del material del video.

## Límites de esta consolidación

No se reabrieron sesiones de cuentas ni se crearon recursos. No hay código de aplicación ni resultados de eficacia medidos.

La estimación de USD 0.11 por sesión de Opus usa tarifas no oficiales. Se excluye como base de presupuesto y capacidad. Las cifras de sesiones posibles y costos máximos de las propuestas deben recalcularse con tarifas oficiales, región, motor, unidades, reintentos y consumo real.

Las afirmaciones particulares sobre límites de runtime, formatos, cuotas y política de cuenta deben cotejarse al integrar. Una propuesta no acredita que una llamada funcione en las cuentas del autor.

Ninguna recomendación autoriza contactar organizadores o publicar mensajes en nombre del autor. El texto de la consulta puede prepararse para su revisión. Una respuesta formal debe conservarse como evidencia.
