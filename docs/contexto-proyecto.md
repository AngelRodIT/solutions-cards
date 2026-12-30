# Contexto del proyecto

Estado al 30 de diciembre de 2026. Este documento reúne el contexto para proponer el MVP. No sustituye las decisiones que aún debe tomar el autor.

Las respuestas posteriores a las tres propuestas están registradas en [las decisiones confirmadas del MVP](preparacion-mvp.md#decisiones-confirmadas-el-30-de-diciembre). Prevalecen sobre las recomendaciones previas.

La instrucción vigente es preparar el desarrollo manteniendo Azure en standby hasta aprobar cuenta y reglas del concurso. El [plan de desarrollo](desarrollo/plan.md) ordena el trabajo independiente de voz.

## Propósito y usuario

El proyecto ayuda a personas de TI que hablan español a explicar su experiencia y responder en inglés para una oportunidad laboral concreta.

El autor aceptó esta dirección: un entrenador que convierte la experiencia del usuario y la oportunidad que busca en un plan diario para aprender, recordar y responder en inglés.

La idea nació como estudio con tarjetas y repaso espaciado para certificaciones. La preparación laboral es el punto de partida actual. Certificaciones sigue como expansión posible.

El plazo de trabajo inicial fue de unos 17 días. La entrega del concurso vence el 15 de enero de 2027 a las 23:59 PST.

## Decisiones del autor que deben conservarse

- La primera combinación de idiomas es español e inglés.
- El público inicial pertenece a TI. El autor rechazó limitar la app a backend, frontend o DevOps.
- La preparación debe poder partir de una vacante, un puesto objetivo y experiencia personal. La carga de CV en PDF con texto seleccionable es indispensable desde la primera versión. Ante escaneados, avisar y permitir otro archivo. No incluir OCR.
- Las dos habilidades de v1 son presentarse y explicar un proyecto. Justificar decisiones queda para después.
- La práctica debe adaptarse a la capacidad de inglés del usuario y reducir la ayuda conforme avance.
- El usuario inicial puede leer frases cortas en inglés y se bloquea al hablar.
- La voz y la corrección de pronunciación son parte importante de la primera versión. La transcripción por sí sola no cumple este objetivo.
- La evaluación de pronunciación y entonación se concentra en frases guiadas, según mediciones validadas. Las respuestas libres reciben análisis de contenido e inglés.
- El avance debe ser medible. El producto debe aportar valor propio mediante personalización, práctica y repaso.
- La app es nueva. TechCards SRS comparte únicamente el concepto de repaso espaciado. Su código no se reutiliza.
- El autor pidió definir el alcance antes de programar. El encargo actual es preparar propuestas y preguntas para completarlo.
- El autor confirmó disponibilidad amplia y posibilidad de conseguir unas tres personas de TI con inglés básico para pruebas en días distintos.
- El recorrido evaluable debe poder completarse como invitado, con voz real y límites de consumo. El registro es opcional para conservar historial.

## Recorrido propuesto durante la conversación

Estos pasos orientan las propuestas. Su detalle todavía admite cambios:

1. Crear una preparación con una vacante o puesto y, opcionalmente, el CV o un resumen de experiencia.
2. Hacer un diagnóstico corto para estimar qué ayuda necesita el usuario.
3. Recuperar experiencias mediante preguntas, incluso en español, y pedir al usuario que confirme el resumen.
4. Practicar una respuesta hablada con apoyo acorde a su capacidad.
5. Revisar la grabación, la transcripción y unas pocas correcciones prioritarias.
6. Practicar fragmentos de pronunciación y volver a responder con menos ayuda.
7. Repasar dificultades y responder una pregunta nueva que compruebe transferencia.

El autor eligió presentarse y explicar un proyecto como habilidades de la primera versión. La sugerencia anterior de incluir justificación de decisiones queda aplazada.

Las pantallas sugeridas fueron inicio con demostración, nueva preparación, diagnóstico, práctica diaria, sesión de voz y progreso. Todavía no existe diseño ni especificación aprobada de cada pantalla.

## Tutor y aprendizaje propuestos

La IA analizaría la oportunidad, haría preguntas, ayudaría a expresar experiencias, explicaría correcciones y propondría ejercicios.

La aplicación controlaría permisos, datos, fechas de repaso, presupuesto y progreso. El flujo sería guiado y por turnos. La propuesta no requiere autonomía para navegar, ejecutar código o enviar solicitudes de empleo.

Los hechos personales deben proceder del usuario y conservar su procedencia. El tutor debe preguntar cuando falte información. Una redacción mejorada no puede atribuir al usuario experiencia o resultados inventados.

Las dimensiones sugeridas de retroalimentación son conocimiento técnico, estructura de la explicación, vocabulario y gramática, y pronunciación. Una rúbrica educativa no equivale a una certificación oficial de idioma ni a una predicción de contratación.

Falta definir el diagnóstico, los niveles de ayuda, las reglas de avance, las métricas y el algoritmo de repaso. Comparar intentos con distinta ayuda puede dar una impresión falsa de avance.

## Tecnología prevista y su estado

| Componente | Dirección actual | Estado |
| --- | --- | --- |
| Aplicación | Next.js 16.2 o posterior, TypeScript, Node.js 24 | Stack previsto. No hay app ni dependencias instaladas. |
| Hosting y backend | Amplify Gen 3, plan Basic | Elegido para el concurso. No se ha creado una app cloud. |
| Datos y acceso | PostgreSQL y autenticación de Amplify, con RLS por usuario | Previsto. Sin esquema ni políticas implementadas. |
| Tutor | Bedrock mediante la integración de Amplify | Dirección acordada. Sin integración creada. |
| Modelo del tutor | Amazon Nova 2 Lite | Recomendación inicial. Falta evaluar calidad y acceso real. |
| Voz | Azure Speech para transcripción y evaluación de pronunciación | Standby por instrucción del autor hasta resolver cuenta y reglas. Sin integración ni llamadas. |
| Audio de ejemplo | Amazon Polly | Propuesto. Falta validar necesidad, voces e integración. |
| Archivos | PDF con texto seleccionable; extracción y revisión de hechos | Escaneados sin OCR: avisar y permitir otro archivo. Límites por definir. Si se persisten archivos, hace falta un bucket S3 externo a Amplify. |

La documentación consultada de Nova 2 Lite admite español e inglés. El modelo no recibe audio. La pronunciación necesita un servicio que analice la grabación.

La documentación actual publica `us.amazon.nova-2-lite-v1:0` como perfil de inferencia para solicitudes desde `us-east-1`. Este perfil puede procesar datos en otras regiones estadounidenses. La disponibilidad en la cuenta aún no se ha comprobado con éxito.

El autor confirmó la distinción entre respuestas libres y ejercicios de frases conocidas. Los ejercicios breves de hasta 30 segundos se sugirieron para pronunciación y prosodia. Falta validar qué mediciones están disponibles, su calidad y cómo explicarlas sin atribuir errores del reconocimiento al usuario.

No se han elegido SDK, librería de agentes, esquema de respuestas ni mecanismos de validación. La propuesta de Nova no implica soporte de salidas estructuradas garantizadas o de Bedrock Agents.

## Entorno real comprobado

Workspace local: raíz del clon de `solutions-cards`. Las rutas específicas de la máquina se conservan en los registros locales, fuera del repositorio.

Repositorio: `https://github.com/AngelRodIT/solutions-cards`. El autor pidió hacerlo público y gestionar el trabajo mediante GitHub Issues y GitHub Actions. La licencia OSI sigue pendiente para la entrega. MIT fue sugerida, pero no se ha añadido.

En la comprobación inicial, la rama era `main` con commit `b4f7f74`. Antes de estos documentos solo estaban el README inicial, el icono y `mise.toml` sin seguimiento. No había instrucciones locales de agentes. La preparación posterior incorpora `AGENTS.md` como entrada al MVP, la arquitectura y el plan.

Las comprobaciones locales del 30 de diciembre devolvieron:

| Herramienta | Versión o resultado |
| --- | --- |
| Node mediante mise | 24.24.0 |
| npm mediante mise | 11.21.3 |
| AWS CLI | 2.44.10 |
| Docker Engine | 29.10.0, servidor accesible |
| Docker Compose | 5.8.0 |
| Skill aws-amplify | v3, instalada para agentes universales y Claude Code |

La instalación utilizó `aws agent-toolkit add-skill --skill-name aws-amplify`. Hay registros locales de instalación y comprobación. La skill se ha leído durante la preparación. Falta demostrar su uso durante la construcción de la app.

La guía de instalación pide reiniciar el agente después de instalar la skill. La conversación no acredita explícitamente ese reinicio. Verificarlo en el arranque de implementación y registrar evidencia antes del código de aplicación.

El perfil AWS `solutions-cards` se autenticó mediante autorización de navegador. Se verificaron identidad y listado Gen 3 el 30 de diciembre a las 02:21 UTC. En ese momento no había apps en `us-east-1`. Una consulta posterior a Bedrock informó sesión vencida. No tratar la autenticación como vigente ni volver a pedir claves estáticas.

Los registros privados de instalación se conservan fuera del repositorio, en el directorio local de evidencia de configuración. El manifiesto inicial decía autenticación pendiente. El archivo posterior `06-aws-access-check.json` acredita el acceso histórico. Una sesión vencida posterior no invalida ese registro.

El autor tiene cuenta Azure y reportó revisión pendiente de Azure for Students. No se ha verificado suscripción activa, crédito disponible, región ni recurso Speech. No hay credenciales Azure en el proyecto.

La apertura de navegador automatizada falló por la configuración del host. La autorización manual de AWS sí funcionó. No basar el plan en que el navegador compartido estará disponible.

## Restricciones del concurso y operación

El texto oficial y las aclaraciones consultadas exigen Amplify en la modalidad gratuita, instalación y uso de su skill, app original y pública durante la evaluación, repositorio público con README y licencia OSI, artículo y video.

El video dura menos de tres minutos, menciona oralmente la competencia y empieza su descripción con `#AWSAmplifyCompetition`. El artículo debe superar 500 palabras e incluir categoría, costos y enlaces. Los materiales de terceros en el video requieren derechos suficientes.

La app debe permanecer accesible para jueces humanos y el sistema de IA hasta el 12 de febrero de 2027. La [verificación de login y acceso](verificacion-acceso-jueces.md) no encontró una prohibición expresa de registro. El autor aceptó el recorrido invitado con voz real limitada y registro opcional. Es una decisión de producto y no se presenta como cláusula literal de las reglas.

Las reglas revisadas no exigen un modelo de IA concreto ni un agente autónomo dentro del producto. Las aclaraciones verificadas permiten servicios AWS adicionales facturados aparte. No se encontró aprobación expresa para Azure Speech. Ausencia de prohibición no equivale a autorización específica.

La categoría sugerida es `#social-good`, por la barrera lingüística de acceso al empleo. Falta comprobar que el alcance y la evidencia de impacto sostienen esta categoría. México no apareció entre las exclusiones revisadas. La elegibilidad completa depende también de edad y demás condiciones personales.

Usar solo Gen 3. Su entorno previsto no incluye Python, tareas programadas, WebSockets ni almacenamiento propio de archivos. El plan Basic pausa el backend tras siete días de inactividad. La continuidad requiere operación y comprobaciones manuales.

Bedrock y voz tienen costos separados. El autor fijó USD 50 como máximo total de desarrollo, pruebas y operación hasta el 12 de febrero de 2027. Sustituye las estimaciones preliminares de USD 20 o USD 25. La modalidad Azure de pago por uso sigue pendiente. No asumir créditos estudiantiles disponibles.

El autor ordenó mantener Azure en standby hasta aprobar la cuenta y aclarar las reglas. El PDF, la práctica por texto, Bedrock, invitados, datos y repasos pueden prepararse de forma independiente. La revisión propuesta del 4 de enero no autoriza reactivar Azure ni reducir el requisito oral automáticamente.

Los datos de pruebas y demostración deben ser ficticios. Las credenciales se gestionan fuera del repositorio. Tratar CV, vacante y transcripción como contenido del usuario, sin permitir que cambien las instrucciones del tutor.

## Preguntas abiertas que deben resolver las propuestas

- Qué experiencia concreta debe completar el usuario inicial y qué significará mejorar.
- Qué tamaño y cantidad de páginas admitirá la importación. PDF con texto está confirmado; escaneados se rechazan con aviso y opción de otro archivo.
- Cómo validar las mediciones de pronunciación y entonación confirmadas para frases guiadas.
- Qué decisión tomar en la revisión de Azure si sigue sin haber aclaración oficial.
- Cómo distribuir y limitar el máximo de USD 50, y si se admite Azure de pago por uso.
- Qué cuotas, retención y mecanismo de aislamiento tendrá la sesión de invitado ya confirmada.
- Qué métricas pueden demostrarse honestamente con el tiempo disponible.
- Qué nombre, estilo visual y prioridades elige el autor.

## Fuentes consultadas

- [Reglas del concurso](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas?tab=rules). El texto completo se recuperó de `rulesContent` en el HTML público. Declara actualización del 9 de diciembre de 2026.
- [Presentación y criterios](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas).
- [Aclaración sobre servicios AWS adicionales](https://builder.aws.com/comment/3NLajbEIMLSmgGKah67UJTrZgBg). Verificada en la investigación previa de esta conversación. El fetch directo posterior falló.
- [Instalación y uso con agentes](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md).
- [Precios y límites de Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html).
- [Capacidades y límites de Nova 2 Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html).
- [Ficha de uso responsable de Nova 2 Lite](https://docs.aws.amazon.com/ai/responsible-ai/nova-2-lite/overview.html).

Este contexto conserva las verificaciones anteriores y distingue los pendientes. No es una aprobación jurídica del uso de Azure ni una comprobación de acceso actual a Bedrock.
