# Plan de desarrollo sin dependencia de Azure

Estado al 30 de diciembre de 2026. Este plan prepara el trabajo; sus tareas de implementación todavía no están hechas.

El seguimiento de ejecución se mantiene en [el issue principal de GitHub](https://github.com/AngelRodIT/solutions-cards/issues/1) y sus sub-issues, con hitos y dependencias. Este documento conserva el diseño técnico. No duplica el estado diario de las tareas.

## Punto de entrada

1. Leer [las decisiones confirmadas](../preparacion-mvp.md#decisiones-confirmadas-el-30-de-diciembre).
2. Leer [la arquitectura y los contratos](arquitectura.md).
3. Empezar por P0 y avanzar por orden de dependencia. Cada tarea termina con su evidencia de aceptación.

Azure está en standby por instrucción del autor hasta aprobar la cuenta y aclarar su uso en el concurso. Esto cubre transcripción, evaluación de pronunciación, entonación y síntesis Azure. La revisión propuesta del 4 de enero no lo reactiva automáticamente.

La preparación por texto, el PDF, las dos habilidades, el repaso, los invitados, las cuentas y Bedrock pueden avanzar de forma independiente. No se ha iniciado la aplicación ni se han creado recursos cloud con este plan.

## P0. Arranque y trazabilidad

**Entrada:** entorno instalado y repositorio de documentación.

- Comprobar la instalación de la skill de Amplify, reiniciar el agente si no está acreditado y registrar su carga antes del código de aplicación.
- Trabajar con Gen 3 y Node fijado en `mise.toml`. Revisar versiones compatibles y fijarlas con lockfile al inicializar.
- Inicializar Next.js con TypeScript conservando la documentación existente. Si el generador rechaza el directorio ocupado, generar en un directorio temporal y copiar únicamente los archivos revisados de la aplicación.
- Definir scripts de desarrollo, lint, comprobación de tipos y build. No documentar esos scripts como existentes hasta crearlos.
- Incluir `test:ci`, lockfile y los scripts exigidos por el workflow. Los tests, tipos, lint y build se ejecutan en runners estándar de GitHub Actions. [CONTRIBUTING.md](../../CONTRIBUTING.md) describe el contrato de CI.
- Inicializar el backend local desde la raíz de la aplicación con `aws amplifygen3 local init --type fullstack` y verificarlo con Docker.

**Aceptación:** arranque y build local reproducibles, documentación conservada, skill acreditada y archivos locales sensibles excluidos de Git. La evidencia se guarda fuera del repositorio y se prepara una copia revisada para el concurso.

## P1. Invitado, recorrido y estados sin servicios pagados

**Depende de:** P0.

- Crear inicio con «Probar sin cuenta», estado de sesión invitada y borrado del caso local.
- Implementar estados de preparación, hechos, pregunta, intento, revisión, reintento, transferencia y próxima práctica.
- Admitir respuesta por texto y tres apoyos: frase completa, palabras clave y sin pistas.
- Mantener la sección de voz pendiente y permitir continuar por texto. Las simulaciones del tutor están identificadas.

**Aceptación:** un caso ficticio completa el recorrido sin registro ni claves cloud. La ayuda abierta queda registrada. No aparece ninguna puntuación acústica ni indicador de práctica oral.

## P2. CV en PDF y hechos confirmados

**Depende de:** P1.

- Elegir el parser tras probar PDF ficticios de una y varias columnas en navegador.
- Implementar selección de PDF con texto, límites, extracción y revisión editable.
- Detectar falta de texto útil y explicar que los escaneados no están admitidos. Permitir otro archivo, sin OCR.
- Conservar referencias de origen para hechos y pedir confirmación antes de usarlos en respuestas personales.
- Incorporar puesto escrito o vacante pegada y preguntas guiadas cuando no haya CV.

**Aceptación:** carga PDF real de prueba y genera texto revisable. Archivo protegido, dañado, escaneado o fuera de límites produce un estado específico. Ningún hecho pendiente se presenta como experiencia confirmada.

## P3. Datos, permisos y consumo

**Depende de:** P1 y el modelo de hechos de P2.

- Crear migraciones para datos de cuentas con grants y RLS. Verificar cada tabla y relación desde dos identidades.
- Mantener datos de invitados aislados en navegador. Probar la sesión del servidor que se usará para cuotas, sin asumir autenticación anónima de Amplify.
- Implementar registro opcional y guardado del historial confirmado en cuenta, con dueño derivado de la sesión.
- Verificar un repositorio de consumo con reserva atómica, conciliación y clave idempotente por identidad y operación.
- Mantener cerradas las llamadas pagadas si falla la reserva o falta una tarifa verificada.

**Aceptación:** dos sesiones invitadas y dos cuentas no cruzan datos. Un invitado no escribe en datos privados o consumo. Dos peticiones simultáneas no pueden reservar por encima del saldo. El doble envío conserva una sola operación.

## P4. Tutor real de texto en Bedrock

**Depende de:** P2 y P3. No depende de Azure.

- Renovar el perfil AWS por navegador cuando sea necesario y comprobar identidad, región e inventario. La autenticación histórica no acredita acceso vigente.
- Verificar disponibilidad y tarifa del modelo candidato. Preparar una llamada mínima acotada dentro del máximo de USD 50.
- Crear el adaptador del tutor con contexto mínimo, validación de respuesta y un reintento como máximo dentro de la reserva.
- Evaluar veinte casos ficticios revisados: ambas habilidades, inglés básico, hechos ausentes, atribución de equipo y texto que intente cambiar instrucciones.
- Registrar utilidad, fidelidad a hechos, formatos válidos, tiempos y consumo. Si no alcanza calidad suficiente, corregir contrato e instrucciones antes de añadir otro modelo.

**Aceptación:** una petición real produce una pregunta y una corrección útiles con evidencia. No se muestran hechos inventados en los casos de aceptación. El resultado medido incluye tamaño de muestra y fallos. Los ejemplos simulados siguen separados.

## P5. Dos habilidades, transferencia y repaso

**Depende de:** P1, P2 y P3. Puede desarrollarse con simulaciones antes de terminar P4.

- Completar presentación personal y explicación de proyecto con el mismo flujo.
- Incluir reintento con menos ayuda y una pregunta de intención nueva basada en hechos confirmados.
- Implementar intervalos iniciales de uno, tres y siete días, sujetos a los resultados observados. Calcularlos al abrir o cerrar una sesión.
- Guardar modalidad y ayuda máxima. Un fallo de servicio no mejora ni empeora el historial.
- Mostrar progreso escrito por separado del oral todavía pendiente.

**Aceptación:** se completan ambas habilidades sin registro, y la cuenta opcional conserva historial. Cambiar la fecha de prueba permite verificar el calendario, identificando la simulación. Retención real requiere volver en otro día.

## P6. Preview y prueba con personas

**Depende de:** P2 a P5 y un build local verificado.

- Preparar despliegue `preview` y comprobar el destino antes de ejecutarlo. Azure permanece desactivado.
- Probar desde sesión limpia, móvil y escritorio: PDF, invitado, práctica escrita, registro opcional, límites y borrado.
- Acordar con unas tres personas de TI con inglés básico dos sesiones en días distintos. Usar historias y CV ficticios en las pruebas y demo.
- Registrar bloqueos, ideas comunicadas, ayuda usada, preguntas nuevas y regreso al repaso. No afirmar mejora oral sin evaluación oral válida.

**Aceptación:** el autor puede revisar el recorrido en una URL real y los fallos están registrados. El estado de voz pendiente está visible. Preview sin Azure no se declara MVP final completo.

## Reactivación de la voz

Estas tareas quedan en standby y fuera del camino activo de desarrollo:

- Acreditar cuenta o suscripción Azure activa y recurso disponible.
- Conservar aclaración favorable verificable del concurso antes de comprometer la integración, según la dirección elegida por el autor.
- Resolver la modalidad de pago si Students no llega, dentro del presupuesto global y sin asumir créditos.
- Verificar tarifas, retención, regiones y formatos; integrar secretos solo en servidor.
- Implementar transcripción y evaluación de frases guiadas. Validar pronunciación y entonación por separado, con abstención ante audio insuficiente.
- Integrar la voz real en invitado, cuotas, reintentos y métricas, sin mezclar progreso escrito y oral.

**Salida de standby:** cuenta y elegibilidad resueltas con evidencia, condiciones de gasto definidas y prueba técnica satisfactoria. Una fecha del calendario o una respuesta simulada no cumple esas condiciones.

El requisito final de voz sigue en el MVP. Si no se desbloquea a tiempo, elevar la decisión al autor antes de cambiar la promesa de entrega. No sustituir el proveedor ni omitir pronunciación por iniciativa del implementador.

## P7. Entrega y continuidad

**Depende de:** recorrido completo y voz validada, o una decisión explícita posterior del autor sobre el alcance.

- Revisar licencia OSI y visibilidad pública del repositorio antes de entregar. Subir documentación a GitHub no cambia por sí solo esa visibilidad.
- Preparar producción después de comprobar preview y el destino del despliegue.
- Reservar el 13 y el 14 de enero para el video, artículo, evidencia de la skill y verificación externa. Dejar el 15 para contingencias.
- Verificar acceso de jueces sin registro, voz real, aislamiento, saldo y errores desde fuera de la cuenta del autor.
- Asignar comprobaciones manuales del backend y del consumo hasta el 12 de febrero. Registrar pausas y recuperación.

**Aceptación:** app pública operativa, repo público con licencia y README reproducible, video y artículo conformes y responsable de continuidad definido.

## Orden de pruebas

Las pruebas deben comprobar comportamientos con consecuencias reales:

- Hechos pendientes o modificados no se usan como si estuvieran confirmados.
- La ayuda vista y la modalidad impiden presentar práctica escrita como avance oral.
- Un intento repetido no modifica dos veces un repaso ni inicia dos llamadas pagadas.
- PDF escaneado y PDF con orden de lectura incorrecto tienen salidas revisables y comprensibles.
- Invitados y cuentas mantienen aislamiento por lectura, escritura y borrado.
- Reservas concurrentes respetan topes por identidad y globales.
- Azure en standby no recibe solicitudes, no exige claves y no devuelve métricas falsas.

## Estado de la preparación

Hecho: documentación del contexto, MVP confirmado, propuestas, revisión de reglas, arquitectura, contratos, protección inicial de archivos locales y workflow de GitHub Actions para validación del repositorio. El backlog y sus dependencias se gestionan en GitHub.

Pendiente: código de aplicación, lockfile, esquema, pruebas ejecutables, acceso vigente a Bedrock, servicios reales, despliegues y voz. No se han ejecutado las tareas P0 a P7 con este documento.
