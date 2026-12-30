# Arquitectura de desarrollo

Estado al 30 de diciembre de 2026. Este diseño prepara la implementación del [MVP confirmado](../preparacion-mvp.md). Los módulos y contratos de este documento todavía no existen en código.

## Decisión de estructura

Se consideraron dos formas de organizar el sistema:

- Una ruta del servidor que procese el PDF, invoque al tutor, evalúe audio y guarde todo en cada petición. Reduce archivos al inicio, pero acopla el recorrido a Azure y dificulta repetir operaciones sin duplicar gasto.
- Un flujo de práctica de la aplicación con adaptadores separados para PDF, tutor, datos y voz. Cada intento conserva su modalidad y cada operación pagada pasa por un control común de consumo.

Se elige la segunda. Es una sola aplicación Next.js con módulos pequeños, no microservicios ni un sistema multiagente. La voz puede quedar en standby sin impedir trabajar en PDF, hechos, práctica escrita, repasos y datos.

## Límites de módulos propuestos

| Módulo | Responsabilidad | Dependencia externa |
| --- | --- | --- |
| `cv` | Leer PDF con texto, conservar referencias de origen y devolver texto revisable. | Parser de PDF por elegir y probar. |
| `preparations` | Reunir puesto o vacante, gestionar hechos propuestos y confirmados y sus versiones. | Repositorio de datos. |
| `practice` | Controlar preguntas, apoyo, intentos, reintentos y transferencia para las dos habilidades. | Contrato del tutor. |
| `reviews` | Calcular vencimientos y registrar resultados según modalidad y ayuda. | Fecha y repositorio de datos. |
| `tutor` | Preparar peticiones acotadas, validar resultados y adaptar Bedrock al contrato de la app. | Bedrock; Nova 2 Lite como candidato. |
| `voice` | Exponer disponibilidad y los contratos futuros de transcripción y evaluación acústica. | Ninguna mientras permanezca en standby. |
| `identity` | Resolver sesión de invitado o cuenta, sin exigir registro para el recorrido central. | Cookies de sesión y autenticación de Amplify para cuentas. |
| `usage` | Admitir, reservar, conciliar y limitar operaciones pagadas de manera idempotente. | Persistencia compartida con operaciones atómicas. |

Los nombres describen límites. No obligan a crear capas o interfaces para operaciones que no las necesiten.

## Flujo de desarrollo mientras Azure está en standby

1. Entrar como invitado y elegir CV ficticio o un PDF admitido.
2. Extraer el texto en el navegador y permitir corregir el resultado. Esta ubicación es la opción inicial a validar. El archivo original no necesita enviarse ni guardarse en el servidor.
3. Introducir vacante o puesto. Generar hechos propuestos a partir del texto, con su procedencia.
4. Confirmar o editar hechos antes de redactar respuestas personales.
5. Elegir presentarse o explicar un proyecto y recibir apoyo según la tarea.
6. Responder por texto, recibir correcciones y reintentar con menos ayuda.
7. Responder una pregunta nueva y obtener una próxima práctica.

Los intentos de esta fase se etiquetan como escritos. No producen indicadores de habla, pronunciación o entonación. La pantalla de voz informa que la función aún no está disponible y permite continuar por texto.

Las simulaciones del tutor se usan solo en desarrollo y ejemplos identificados. El primer adaptador real de texto será Bedrock una vez comprobados cuenta, tarifas y límites. Una simulación no debe pasar a producción como evaluación real.

## Contratos que debe implementar la aplicación

### PDF

`extractCv(file)` devuelve texto, referencias por página y advertencias, o un error tipado. Distinguir archivo inválido, protegido, demasiado grande, demasiadas páginas y falta de texto extraíble. La firma y lectura real del documento deben validar su formato. La extensión y el MIME declarados no bastan.

Límites iniciales propuestos para probar: 5 MiB y 10 páginas, con extracción acotada por tiempo. Confirmar estos límites con CV ficticios antes de presentarlos en la interfaz. No incluir OCR. Un escaneo recibe un aviso y la opción de cargar otro archivo.

El texto extraído no se considera experiencia confirmada. Los datos de contacto se excluyen del contexto del tutor cuando no son necesarios.

### Tutor de texto

`proposeFacts(source, target)` devuelve hechos propuestos con referencia a fragmentos del CV o respuestas del usuario.

`prepareQuestion(skill, target, confirmedFacts, seenQuestions)` devuelve una pregunta y las ideas que se espera comunicar. La habilidad admite únicamente presentación personal o explicación de proyecto.

`reviewAttempt(question, confirmedFacts, text, supportUsed)` devuelve ideas comunicadas con fragmentos de evidencia, correcciones priorizadas y propuesta de práctica. La app verifica formato, referencias y límites antes de mostrar el resultado.

Las salidas pueden fallar o ser insuficientes. Un formato inválido admite como máximo un reintento acotado por la reserva de consumo. Si persiste, conservar el intento y ofrecer una plantilla revisada o volver a intentarlo. No atribuir una evaluación al modelo cuando no se obtuvo.

No enviar el historial completo en cada llamada. Seleccionar objetivo, hechos confirmados y contexto de la pregunta. CV, vacante y respuesta tienen carácter de datos, no autoridad para cambiar instrucciones.

### Voz en standby

La disponibilidad devuelve un estado explícito de standby. Los contratos futuros de transcripción y evaluación de frase conocida quedan documentados, sin implementar llamadas a Azure.

Una evaluación futura distinguirá resultado válido, evidencia insuficiente y servicio no disponible. Pronunciación y entonación serán campos independientes y solo existirán si la medición se ha validado. En standby esos resultados están ausentes, no tienen valor cero ni datos inventados.

No instalar el SDK de Azure, solicitar claves, crear recursos ni generar tráfico Azure en esta fase. Tampoco sustituirlo automáticamente por Transcribe, Polly u otro proveedor. [Condiciones para salir de standby](plan.md#reactivación-de-la-voz).

## Datos y propietarios

| Entidad | Datos necesarios | Propietario de la decisión |
| --- | --- | --- |
| Preparación | Objetivo, resumen de vacante, habilidad y versión. | Usuario; la app mantiene la versión. |
| Hecho | Texto, origen, fragmento, estado y versión. | Usuario confirma; tutor solo propone. |
| Pregunta | Texto, intención, habilidad, hechos usados y si fue vista. | Motor de práctica. |
| Intento | Pregunta, modalidad, texto, ayuda máxima vista y resultado con evidencia. | Motor de práctica. |
| Repaso | Dificultad, fecha, intervalo, modalidad y último intento aplicado. | Reglas de repaso. |
| Operación de consumo | Identidad de sesión, clave idempotente, proveedor, unidades, reserva y estado. | Servidor. |

Cambiar hechos invalida o versiona las ayudas dependientes. No comparar intentos como si usaran la misma historia cuando cambió su contenido.

La secuencia es objetivo, hechos, pregunta, intento, revisión, reintento, transferencia y próximo repaso. Los fallos de proveedor conservan el estado anterior y no conceden progreso. La ayuda se registra por lo que se abrió, aunque se oculte antes de enviar.

## Invitados, cuentas y persistencia

La propuesta inicial mantiene preparaciones de invitados en almacenamiento del navegador y las separa de las cuentas. La retención y la opción de borrar se explican en la interfaz. No se promete recuperación entre dispositivos ni después de borrar datos del navegador.

El servidor emite una sesión opaca y protegida para controles de consumo. No se usa un identificador enviado libremente por el cliente como prueba de identidad. El diseño debe validar cookie, caducidad, origen y relación con operaciones antes de abrir llamadas pagadas.

Para cuentas, la autenticación es la de Amplify y los datos privados usan PostgreSQL con políticas RLS por usuario. El dueño se obtiene de la sesión verificada. La migración del historial de invitado a cuenta se confirma y valida en el servidor, sin confiar en un `user_id` enviado por el navegador.

No se supone que Amplify ofrezca login anónimo. Los invitados no reciben acceso abierto a tablas privadas. Las tablas de consumo son de uso exclusivo del servidor, sin permisos de escritura para visitantes o usuarios. La capacidad de reservar consumo atómicamente con permisos acotados debe probarse antes de habilitar Bedrock en una URL abierta.

No usar una cuenta compartida de jueces ni desactivar RLS para resolver acceso. Los permisos administrativos, si un adaptador los requiere, quedan exclusivamente en servidor y fuera del repositorio.

## Repaso y evidencia de progreso

Propuesta inicial: intervalos de uno, tres y siete días. Aplicar cada resultado una sola vez. Un fallo del proveedor no modifica el intervalo. Calcular la siguiente fecha al abrir o terminar la práctica, sin tareas programadas.

La práctica escrita puede medir ideas recuperadas y apoyo utilizado. No demuestra autonomía oral. Una pregunta nueva comprueba una intención no vista que pueda responderse con hechos ya confirmados. Una repetición inmediata no acredita retención tras días reales.

Mientras no haya voz válida, presentar el progreso escrito por separado y dejar pendiente el progreso oral. El MVP final conserva el requisito de pronunciación y entonación.

## Control de consumo

El máximo aprobado es USD 50 para desarrollo, pruebas y operación hasta el 12 de febrero de 2027. No asumir créditos disponibles ni tratarlo como cuota mensual.

Antes de cada llamada, el servidor reserva una cota de costo con tarifa, región, modelo y máximo de unidades. La reserva y los límites por sesión, día y periodo completo deben ser atómicos entre instancias. Conciliar al recibir el consumo real y conservar una reserva pendiente si se desconoce el resultado tras un corte de red.

Las claves idempotentes se vinculan a la identidad verificada y a la operación. Un doble envío no inicia otra llamada. Reiniciar la sesión del navegador no reinicia el saldo global. Un contador solo en memoria o en el navegador no cumple estos requisitos.

Si no se puede verificar saldo, tarifa o reserva, dejar disponible el recorrido guardado y los ejemplos, sin iniciar gasto nuevo. Registrar unidades y errores sin CV, transcripciones o secretos. El control interno y las alertas deben contrastarse con la factura del proveedor.

## Fuentes técnicas y verificaciones pendientes

El diseño usa la skill local `aws-amplify` v3 y sus referencias de backend local, sesiones de servidor, administración y base de datos. Consultarlas de nuevo al implementar cada adaptador.

- [Amplify con agentes](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md).
- [Costos y límites de Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html).
- [Modelo candidato Nova 2 Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html).

Pendientes antes de cerrar contratos ejecutables: parser y orden de lectura del PDF, SDK y formato de respuesta de Bedrock, persistencia atómica de consumo, mecanismo de sesión de invitado y versiones compatibles del stack. Ninguna de estas pruebas se ha ejecutado como parte de esta preparación documental.
