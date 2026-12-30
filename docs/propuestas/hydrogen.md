# Propuesta de MVP: Entrenador de Entrevistas en Inglés para Talento de TI

**Autor de la propuesta:** Agy Hydrogen (`gemini-4-hydrogen`)\
**Fecha:** 30 de diciembre de 2026\
**Estado:** Propuesta para revisión del autor (sin implementación ni recursos creados)\
**Énfasis:** Experiencia de usuario, diferenciación, demostración para jueces y claridad de decisiones pendientes.

Nota de integración: las opciones de esta propuesta requieren decisión del autor. Usar servicios AWS no garantiza por sí solo la elegibilidad. La alternativa Transcribe y Polly reduce la corrección de pronunciación a práctica guiada y reconocimiento de palabras. Ese cambio afecta un requisito del autor y no está aprobado. Se corrigió el comando de autenticación para el perfil real.

---

## 0. Mapa de estado: qué está decidido, qué es recomendación y qué está bloqueado

Para no confundir borradores previos con acuerdos cerrados, esta propuesta separa explícitamente cuatro niveles de certeza:

| Categoría | Elementos |
| --- | --- |
| **Decisiones aprobadas por el autor** | Idiomas iniciales español–inglés; público amplio de TI (no limitado a backend, frontend o DevOps); entrada desde vacante, puesto objetivo y experiencia (CV deseado); adaptación al nivel de inglés con reducción gradual de ayuda; voz y corrección de pronunciación indispensables en v1 (la transcripción sola no basta); avance medible con valor propio; app nueva sin reutilizar código de TechCards SRS; Amplify Gen 3 (plan Basic). |
| **Recomendaciones previas (NO aprobadas aún)** | Modelo Amazon Nova 2 Lite (`us.amazon.nova-2-lite-v1:0`); Azure Speech para transcripción y pronunciación; Amazon Polly para audio de ejemplo; 3 habilidades iniciales (presentarse, explicar proyecto, justificar decisión); presupuesto preliminar de USD 20; categoría `#social-good`; licencia MIT; nombre del producto. |
| **Bloqueos / incógnitas reales observadas** | Sesión AWS vencida tras la comprobación inicial (no asumir acceso vigente a Bedrock); Azure for Students en revisión y sin verificación de suscripción, región, recurso ni aprobación expresa para el concurso; apertura automatizada de navegador fallida en el host; repositorio privado y sin licencia OSI; reinicio del agente tras instalar skill `aws-amplify` v3 sin evidencia explícita en registro. |
| **Suposiciones de esta propuesta** | Se asume un equipo de desarrollo de 1 persona asistida por IA con ~16 días efectivos (30 dic – 15 ene); se asume que el usuario tiene micrófono en navegador moderno (Chrome/Edge/Firefox) y que la demo pública debe funcionar sin exigir registro previo al juez. |

---

## 1. Promesa del producto y caso de uso concreto

### Promesa en una frase
**Convierte tu experiencia real en TI y una vacante concreta en un entrenamiento diario guiado por voz que adapta la ayuda a tu nivel de inglés, corrige tu pronunciación y demuestra mejora real al responder sin guion.**

### Caso de uso concreto
**Persona:** Sofía, ingeniera de QA / automatización en México (3 años de experiencia), con buen criterio técnico en español pero inglés conversacional básico-intermedio (A2/B1): entiende documentación escrita, pero se bloquea al hablar en entrevistas y teme pronunciar mal términos clave (*regression, pipeline, bottleneck, flaky tests*).\
**Objetivo:** Aplicar a una vacante remota de *QA Automation Engineer* que exige explicar en inglés cómo diseña pruebas y resuelve incidentes.\
**Uso:** Sofía no tiene su CV actualizado en inglés. Pega el texto de la vacante, responde 3 preguntas rápidas en español sobre un proyecto real suyo, confirma los hechos extraídos (sin que la IA invente métricas) y completa su primera sesión de 12 minutos: responde con apoyo estructural, recibe 2 correcciones concretas (una gramatical y una de pronunciación sobre un fragmento de su propia respuesta), practica ese fragmento de 20 segundos y vuelve a responder con menos ayuda.

### Diferenciación frente a alternativas genéricas
¿Por qué un juez o un usuario elegiría esto en lugar de abrir ChatGPT o usar Duolingo?

1. **Verdad con procedencia («Hechos confirmados»):** Un chat genérico suele adornar respuestas inventando logros (*"reduje la latencia un 40%"*). Aquí la app separa los **hechos confirmados por el usuario** de la **redacción en inglés**, evitando alucinaciones en el historial profesional.
2. **Andamiaje decreciente verificable:** La app no da siempre el mismo nivel de ayuda. Mide el desempeño **junto con el nivel de apoyo usado** (Apoyo Alto → Apoyo Medio → Sin Ayuda), evitando la ilusión de progreso.
3. **Bucle de voz en dos tiempos (respuesta libre + micro-ejercicio de frase conocida):** Evaluar pronunciación en habla libre pura es ruidoso y frustrante para principiantes. El tutor extrae **1 o 2 frases críticas de la propia respuesta del usuario** y las convierte en un ejercicio breve (15–30 s) donde el texto esperado es conocido, permitiendo evaluación fonética/prosódica precisa antes de reintentar la respuesta completa.
4. **Agnóstico al rol de TI:** Usa plantillas de competencias transversales a TI (desarrollo, QA, datos, soporte, cloud/infraestructura, producto técnico) en lugar de encerrar al usuario en preguntas de un solo lenguaje o stack.

---

## 2. Recorrido de la primera sesión (UX detallada)

El flujo está diseñado para que un usuario con **inglés básico** y **sin CV** complete un ciclo de valor en **10–15 minutos** sin quedar bloqueado.

```
[Inicio / Demo Pública]
        │
        ▼
[1. Nueva preparación] ──► Opción A: Pegar vacante + texto/PDF de CV
        │                   Opción B: Puesto libre + perfil TI (sin CV)
        │                   Opción C: Perfil demo precargado (1 clic, ideal jueces)
        ▼
[2. Diagnóstico corto (2-3 min)] ──► 1 autoevaluación + 1 micro-respuesta hablada (20-30s)
        │                             Asigna nivel inicial de apoyo (Alto / Medio / Bajo)
        ▼
[3. Recuperación de experiencias] ──► 2-3 preguntas en español sobre proyectos reales
        │                             Usuario edita/confirma su "Ficha de Hechos"
        ▼
[4. Práctica hablada (Intento 1)] ──► Con andamiaje según nivel (en inglés básico:
        │                             bloques + frases puente + audio ejemplo lento)
        ▼
[5. Revisión enfocada] ──► Transcripción + máx. 3 hallazgos prioritarios
        │                   (1 estructura/técnico, 1 vocabulario/gramática, 1 pronunciación)
        ▼
[6. Micro-ejercicio de pronunciación] ──► Frase de 15-30s extraída de SU respuesta
        │                                 Escucha modelo → Graba → Feedback fonético claro
        ▼
[7. Re-intento con menor ayuda + Transferencia]
        ├──► Re-intento de la misma pregunta bajando 1 nivel de apoyo
        └──► 1 pregunta nueva relacionada (prueba de transferencia) + Cierre con plan diario
```

### Comportamiento específico para inglés básico (A1/A2)
- **Interfaz y guía en español:** Toda la navegación, instrucciones y explicaciones de errores están en español claro. El inglés vive dentro de las tarjetas de práctica.
- **Sin página en blanco:** En el Nivel de Apoyo Alto, el usuario ve:
  1. **Estructura en 3 bloques** (Contexto → Qué hice → Resultado real).
  2. **Frases puente clicables/visibles** (*"In my previous role, I worked on..."*, *"The main problem was..."*).
  3. **Glosario de 4–6 términos técnicos** de su propia vacante/perfil con botón de **audio modelo** (velocidad normal y 0.8x si el servicio TTS lo soporta).
- **Rescate en diagnóstico:** Si en el diagnóstico el usuario no logra hablar 20 segundos en inglés, la app no lo reprueba; lo ubica en **Apoyo Alto** y le permite escuchar primero la frase modelo antes de grabar.

### Comportamiento cuando falta el CV
- El usuario elige su **área de TI** (Desarrollo, QA/Testing, Datos/BI, Soporte/Sistemas, Cloud/DevOps, Seguridad, Otro), escribe el **puesto objetivo** (y opcionalmente pega la vacante) y marca su experiencia aproximada.
- El tutor lanza **3 preguntas breves en español**:
  1. *¿Cuál fue el último problema técnico o proyecto que resolviste?*
  2. *¿Qué herramientas, lenguajes o procesos usaste?*
  3. *¿Qué cambió o qué aprendiste al terminarlo?*
- Con eso genera una **Ficha de Experiencia Confirmada** (3–4 viñetas en español e inglés) con botón explícito de **"Confirmar hechos"** o **"Editar"** antes de pasar a practicar.

---

## 3. Alcance del MVP: imprescindible, opcional y excluido

Dado el plazo al **15 de enero de 2027** (~16 días), el alcance debe proteger el núcleo diferenciador (experiencia TI + voz/pronunciación + andamiaje decreciente + demo para jueces) y recortar lo periférico.

### Imprescindible (Core MVP)
1. **Pantalla de Inicio + Modo Demo para Jueces:** Explicación clara del problema (`#social-good`), acceso inmediato a 2 perfiles demo ficticios sin login, y acceso autenticado para crear preparaciones propias.
2. **Creación de preparación (3 entradas):** Puesto objetivo + perfil TI, vacante pegada (texto) y experiencia mediante **texto pegado o preguntas guiadas sin CV**. *(Nota sobre PDF: ver recorte abajo).*
3. **Diagnóstico corto + Ficha de Hechos Confirmados:** Clasificación en 3 niveles de apoyo y confirmación explícita de hechos del usuario.
4. **Habilidades cubiertas en v1 — Propuesta recortada a 2 habilidades:**
   - *Habilidad 1:* Presentación profesional enfocada a la vacante (*"Tell me about yourself"*).
   - *Habilidad 2:* Explicar un proyecto o resolución de problema técnico (*"Walk me through a project or incident"*).
   - *Nota de conflicto con recomendación previa:* La conversación previa sugirió 3 habilidades (incluyendo *justificar una decisión técnica*). Proponemos **dejar 2 habilidades completas y pulidas** para el 15 de enero y pasar *justificar una decisión técnica* a ampliación opcional. Si el autor exige las 3, se requiere simplificar el flujo de revisión para no comprometer calidad de voz y pruebas.
5. **Sesión de voz con bucle completo:** Grabación en navegador (máx. 60–90 s en respuesta libre, 15–30 s en micro-ejercicio), transcripción, retroalimentación en 4 dimensiones (con máx. 3 prioridades accionables), micro-ejercicio de pronunciación sobre frase conocida, y re-intento con menor ayuda + 1 pregunta de transferencia.
6. **Progreso y repaso diario mínimo:** Registro de sesiones, nivel de apoyo por habilidad, cola de repaso espaciado simple (intervalos fijos adaptados por desempeño: 1d / 3d / 7d) y vista de evolución para la demo.

### Ampliaciones opcionales (solo si los hitos core cierran antes del 11 de enero)
- **Carga de CV en PDF** (extracción de texto en cliente o ruta API efímera sin persistir archivo, evitando montar bucket S3 en v1).
- **Tercera habilidad:** Justificar una decisión técnica (*trade-offs*).
- **Audio de ejemplo generado con Amazon Polly** (si no se implementa antes, usar audio pregrabado para frases puente del demo o Web Speech API del navegador como apoyo secundario documentado).

### Exclusiones explícitas de esta edición (v1)
- Certificaciones de TI (estudio de tarjetas para AWS/Azure/etc.).
- Simulacro de entrevista en tiempo real con avatar o WebSockets bidireccionales.
- Carga y almacenamiento persistente de archivos PDF/audio en S3 (costos, privacidad y complejidad extra).
- Analítica avanzada de cohortes, pagos/suscripciones o envío de postulaciones a empleos.
- Reutilización de código de TechCards SRS.

---

## 4. Gobernanza del sistema: Tutor IA vs. Aplicación vs. Usuario

Separar responsabilidades evita alucinaciones, costos descontrolados y progreso engañoso.

| Responsable | Qué controla exactamente |
| --- | --- |
| **Aplicación (código determinista)** | Autenticación y aislamiento por usuario (RLS); presupuesto y cuotas por sesión/día (conteo de turnos de IA y segundos de audio); cálculo del nivel de apoyo permitido; máquina de estados de la sesión (diagnóstico → hechos → intento 1 → drill → intento 2 → transferencia); programación de fechas de repaso (SRS simple); sanitización de entradas (vacante/CV/transcripción tratados como datos no confiables, nunca como instrucciones). |
| **Tutor IA (LLM en Bedrock)** | Extraer requisitos clave de la vacante; formular preguntas en español para rescatar experiencia; redactar propuestas de respuesta en inglés usando **únicamente** hechos confirmados; evaluar respuesta libre en 3 dimensiones textuales (conocimiento técnico, estructura, vocabulario/gramática); elegir 1–2 frases clave para el drill de pronunciación; generar la pregunta nueva de transferencia. |
| **Servicio de Voz (Speech)** | Transcribir audio del usuario; en el micro-ejercicio de frase conocida, devolver métricas de pronunciación/precisión por palabra o fonema (si el proveedor lo soporta). *No interpreta intención ni inventa explicaciones.* |
| **Usuario** | Confirmar o corregir sus **Hechos Reales** antes de practicar; elegir cuándo grabar; decidir si solicita traducción/audio de apoyo; autoevaluar su comodidad al cierre. |

**Regla de oro de procedencia:** Todo hecho en la tabla `user_facts` lleva `source` (`user_input` | `user_confirmed_qa`) y `confirmed_at`. El prompt del tutor recibe únicamente `user_facts` confirmados con instrucción estricta de no añadir cifras, tecnologías ni responsabilidades ausentes.

---

## 5. Recomendación de modelo y voz (viabilidad técnica vs. elegibilidad)

> **Distinción crítica:** Que un servicio funcione técnicamente o no aparezca prohibido en las reglas **no equivale** a aprobación oficial del concurso ni a tener créditos disponibles.

### Modelo de texto (Tutor)
- **Recomendación:** **Amazon Nova 2 Lite** vía Amazon Bedrock (`us.amazon.nova-2-lite-v1:0` desde `us-east-1`), sujeto a prueba real de acceso en la cuenta AWS del autor.
- **Por qué:** Es nativo de AWS (alineado con reglas del concurso sobre servicios AWS adicionales), soporta español e inglés y tiene bajo costo/latencia para turnos conversacionales cortos.
- **Precaución técnica:** Nova 2 Lite **no recibe audio** y no garantiza salidas estructuradas estrictas en todos los modos sin validación. La app debe validar el JSON devuelto (p. ej. con Zod) y aplicar reintento/fallback si el formato falla.
- **Alternativa si Nova 2 Lite no está habilitado o falla en pruebas:** Otro modelo de texto ligero disponible en Bedrock en `us-east-1` (p. ej. Claude Haiku o Nova Micro/Pro según catálogo habilitado en la cuenta).

### Servicio de Voz y Pronunciación
El autor estableció que **la voz y la corrección de pronunciación son parte importante de v1; la transcripción sola no cumple este objetivo**.

- **Opción A (Recomendada si hay cuenta/créditos Azure y se acepta el riesgo de elegibilidad):** **Azure AI Speech (Pronunciation Assessment)**.
  - *Ventaja técnica:* Es de los pocos servicios comerciales con evaluación directa de pronunciación (precisión, fluidez, completitud y puntuación por palabra/fonema) contra un texto de referencia, ideal para nuestro **micro-ejercicio de 15–30 segundos**.
  - *Riesgo:* Azure for Students está en revisión pendiente y **no hay confirmación escrita de los organizadores** de que un servicio externo de IA/voz de Microsoft sea elegible sin objeciones en el concurso de AWS Amplify.
- **Opción B (Contingencia 100% AWS si Azure no se aprueba o no se desbloquea a tiempo):**
  - **Transcripción:** Amazon Transcribe para obtener texto y nivel de confianza por palabra. Falta validar un transporte compatible con el runtime elegido. El modo batch requiere S3 y contradice el recorte de archivos si se introduce sin modificar la arquitectura.
  - **Limitación honesta:** Amazon Transcribe **no ofrece** evaluación fonética/prosódica nativa equivalente a Azure Pronunciation Assessment. Si caemos en Opción B, podemos señalar palabras con baja confianza de reconocimiento o diferencias respecto a la frase objetivo, **pero NO debemos presentarlo como medición acústica de pronunciación nativa** (cumpliendo la regla de honestidad del handoff).
- **Audio de ejemplo (TTS):**
  - **Amazon Polly** (voces en inglés estándar/neural para reproducir frases puente y la frase del micro-ejercicio). Es nativo AWS, muy barato en textos cortos y no depende de Azure.

---

## 6. Arquitectura mínima y datos necesarios

### Estado confirmado vs. pendiente de prueba real

| Pieza | Estado actual | Qué falta comprobar antes de construir |
| --- | --- | --- |
| **Next.js 16.2+ / TypeScript / Node 24** | Node 24.24.0 y npm 11.21.3 confirmados en local (`mise`). | Inicializar proyecto y compatibilidad con Amplify Gen 3. |
| **AWS Amplify Gen 3 (plan Basic)** | Confirmado que CLI AWS existe y hubo acceso previo; sin app creada aún. | Re-autenticar perfil `solutions-cards`, verificar que el agente reinició con la skill `aws-amplify` v3 y crear app Gen 3 en `us-east-1`. |
| **PostgreSQL + Auth + RLS** | Previsto en arquitectura; sin esquema ni políticas aún. | Confirmar provisión/conexión en Amplify Gen 3 y probar RLS por `user_id` + acceso de solo lectura/cuota para Demo Pública. |
| **Amazon Bedrock (Nova 2 Lite)** | Sesión AWS posterior venció; disponibilidad real en cuenta **sin comprobar**. | Ejecutar llamada de prueba real en `us-east-1` y medir latencia/calidad en español-inglés. |
| **Azure Speech / AWS Transcribe + Polly** | Sin credenciales Azure; elegibilidad Azure **sin confirmación escrita**. | Verificar estado de Azure for Students o activar plan B (Transcribe + Polly). |
| **Restricciones Amplify Gen 3** | Confirmado: sin Python, sin cron/tareas programadas, sin WebSockets, sin almacenamiento propio de archivos. | Diseñar grabación en navegador (Web Audio/MediaRecorder → Blob enviado por HTTP POST a Route Handler) sin WebSockets ni S3. |

### Flujo de arquitectura mínima (sin WebSockets ni S3)
1. **Frontend (Next.js App Router):** Graba audio en el navegador (`MediaRecorder`, límite estricto 90 s para respuesta / 30 s para drill), muestra ondas/tiempo, reproduce audio de Polly y renderiza tarjetas de apoyo.
2. **Backend (Next.js Route Handlers en Amplify Gen 3):**
   - `POST /api/preparations` — Normaliza vacante/perfil (con prompt anti-inyección) y extrae competencias clave.
   - `POST /api/facts/confirm` — Guarda hechos confirmados por el usuario.
   - `POST /api/sessions/evaluate` — Recibe audio (FormData/base64 acotado en tamaño), verifica cuota, llama a Speech/Transcribe + Bedrock Nova 2 Lite, valida JSON y guarda intento en PostgreSQL.
   - `POST /api/tts` — Genera o devuelve audio corto de Polly (cacheable en memoria/BD por hash de texto para ahorrar costos).
   - **Nota sobre memoria/privacidad:** El audio grabado se procesa en tránsito y **se descarta tras obtener transcripción y métricas**; no se persiste en S3 ni en PostgreSQL.

### Modelo de datos mínimo (PostgreSQL con RLS)
1. `profiles` (`user_id`, `native_lang`, `it_area`, `diagnosed_support_level`, `daily_quota_used`, `updated_at`)
2. `preparations` (`id`, `user_id`, `role_title`, `it_area`, `job_description_summary`, `is_demo`, `created_at`)
3. `user_facts` (`id`, `preparation_id`, `user_id`, `fact_es`, `fact_en`, `source`, `confirmed_at`)
4. `practice_attempts` (`id`, `preparation_id`, `user_id`, `skill_type`, `attempt_number`, `support_level_used`, `transcript`, `feedback_json`, `pronunciation_score_json`, `is_transfer_question`, `created_at`)
5. `review_items` (`id`, `user_id`, `preparation_id`, `target_phrase`, `issue_type`, `next_review_at`, `interval_days`, `last_result`)

---

## 7. Criterios observables para saber que el MVP funciona

No medimos "fluidez oficial" ni "probabilidad de contratación". Medimos **evidencia observable de aprendizaje dentro de la sesión**:

1. **Tasa de finalización de principiantes sin CV:** Un usuario de prueba en perfil inglés básico y sin CV completa de principio a fin (preparación → diagnóstico → confirmación de hechos → intento 1 → drill → intento 2 → transferencia) en **≤ 15 minutos**.
2. **Integridad de hechos (0 alucinaciones):** El 100% de las métricas, tecnologías y responsabilidades sugeridas en el intento 2 provienen de `user_facts` confirmados o de la pregunta de transferencia, sin inventar logros.
3. **Mejora observable con menor ayuda (regla anti-engaño):**
   - El sistema registra explícitamente `(support_level_used, score_rubric, pronunciation_phrase_score)`.
   - **Resultado educativo que se busca observar:** El usuario pasa de `support_level = 3` (Apoyo Alto) en el Intento 1 a `support_level = 2` o `1` en el Intento 2 manteniendo o mejorando la cobertura de los 3 bloques de respuesta (Contexto, Acción, Resultado). La app registra si hubo mejora de pronunciación al comparar la misma frase. Una sesión sin mejora también es un resultado válido y no debe ocultarse ni convertirse en una falla funcional de la app.
   - En la UI nunca se compara un intento con Apoyo Alto como si fuera equivalente a uno Sin Ayuda: la etiqueta del nivel de apoyo siempre acompaña al indicador.
4. **Prueba de transferencia (pregunta nueva):** Al final de la sesión, el usuario responde una **pregunta nueva no ensayada** (variación del mismo tema técnico) en nivel de apoyo reducido y logra estructurar al menos 2 de 3 bloques técnicos comprensibles.
5. **Validación de demo pública:** Un evaluador externo abre la URL pública en navegador limpio (incógnito), ejecuta el recorrido demo completo sin crear cuenta, ve el impacto de pronunciación y el progreso, y la app respeta los topes de consumo.

---

## 8. Plan de trabajo por hitos y primera entrega verificable

Ventana: **30 de diciembre de 2026 → 15 de enero de 2027** (17 días calendario; cierre recomendado de código el 13 de enero para dejar 2 días de video, artículo y pruebas).

### Primera entrega verificable (Hito 1 — Meta: 2 de enero de 2027)
> **Qué puede verificar el desarrollador y el autor:**\
> Un vertical slice desplegado (o corriendo en Amplify Sandbox/Preview) con: (1) repositorio público con licencia OSI, (2) proyecto Next.js 16.2+ conectado a Amplify Gen 3 con Auth + PostgreSQL/RLS, (3) una ruta de prueba que recibe un texto de vacante + audio corto de 15 s, llama exitosamente a Bedrock (Nova 2 Lite) y al proveedor de voz elegido, y devuelve un JSON validado con transcripción + feedback.\
> Si Hito 1 pasa, queda demostrada una integración inicial. Siguen pendientes las pruebas de navegadores, límites, permisos, cuotas, latencia y calidad con más casos.

### Hitos siguientes y camino crítico

| Hito | Fechas objetivo | Entregable clave | Decisiones necesarias ANTES de iniciar el hito |
| --- | --- | --- | --- |
| **H0. Desbloqueo** | 30 – 31 dic | Re-autenticar AWS, validar skill `aws-amplify` v3, definir proveedor de voz y presupuesto, publicar repo + licencia OSI. | **Q1 (Voz/Azure)**, **Q2 (Presupuesto)**, **Q5 (Licencia/Nombre)**, **Q7 (Modelo/Acceso AWS)**. |
| **H1. Primera entrega verificable** | 1 – 2 ene | Skeleton Next.js + Amplify Gen 3 + Auth + DB + prueba real Bedrock + Speech + Polly. | Confirmación de acceso real a Nova 2 Lite en `us-east-1`. |
| **H2. Núcleo de preparación y hechos** | 3 – 5 ene | Flujo sin CV / con vacante, diagnóstico corto, recuperación en español y Ficha de Hechos Confirmados. | **Q3 (Alcance de habilidades: 2 vs 3)**, **Q6 (Formato CV: texto vs PDF)**. |
| **H3. Bucle de voz y andamiaje** | 6 – 9 ene | Grabación 2 tiempos, feedback en 4 dimensiones (máx. 3 prioridades), drill de pronunciación, re-intento con menos ayuda y pregunta de transferencia. | **Q4 (Acceso demo jueces y límites)**. |
| **H4. Progreso, Demo Pública y QA** | 10 – 12 ene | Landing + 2 perfiles demo precargados, repaso espaciado simple, pruebas E2E con perfiles TI variados, endurecimiento de cuotas. | **Q8 (Categoría `#social-good` y estilo visual)**. |
| **H5. Video, Artículo y Entrega** | 13 – 15 ene | Video <3 min (`#AWSAmplifyCompetition`), artículo >500 palabras con costos y enlaces, verificación final en URL pública. | Revisión final del autor antes de enviar. |
| **Post-entrega (Operación)** | 16 ene – 12 feb | Ping/comprobación manual semanal (cada <6 días) para evitar que Amplify Basic pause el backend tras 7 días de inactividad. | Ninguna nueva; rutina operativa. |

---

## 9. Riesgos concretos y opciones de resolución

| Riesgo | Probabilidad / Impacto | Opciones concretas de resolución |
| --- | --- | --- |
| **1. Azure Speech sin aprobación escrita en concurso o sin créditos estudiantiles a tiempo** | Alta / Crítico | **Opción A:** Resolver acceso y elegibilidad de Azure con un plazo acordado y documentar costos. **Opción B, sujeta a aprobación del autor:** Usar **Amazon Transcribe + Amazon Polly** y reducir la promesa a práctica guiada de frases con audio modelo y palabras reconocidas. Cambia el requisito de pronunciación. Tampoco garantiza elegibilidad o plazo. |
| **2. Costos desbordados en Demo Pública (jueces humanos + bot/IA + tráfico abierto)** | Media / Alto | Implementar **cuota dual**: (a) En Demo Pública sin login, permitir solo perfiles precargados con 2 turnos de IA/voz en vivo por sesión/IP y respuestas de tour pre-cacheadas; (b) Con login, tope diario por usuario (p. ej. 10 turnos/día); (c) Tope estricto de duración de audio (90 s / 30 s) y presupuesto con alerta en AWS Budgets. |
| **3. Sesiones cloud vencidas / Amplify Basic pausado tras 7 días** | Alta / Crítico | Renovar el perfil con `aws login --profile solutions-cards`. Este perfil usa AWS Login, no IAM Identity Center SSO. Definir comprobaciones manuales del backend cada cinco días y un procedimiento de reanudación si se pausa. Una sesión CLI vencida no implica que una app desplegada deje de funcionar. |
| **4. Navegador automatizado no disponible en entorno local** | Confirmado / Medio | No depender de automatización de navegador en el host para pruebas o logins; usar pruebas unitarias/API en local + verificación manual del autor en su navegador para flujos de micrófono y Auth. |
| **5. Inyección de instrucciones vía CV, vacante o transcripción** | Media / Medio | Encapsular todo texto de usuario en delimitadores claros (`<user_vacante>`, `<user_transcript>`) con instrucciones de sistema inmutables y validación estricta de esquema JSON en el servidor. |

---

## 10. Preguntas priorizadas para el autor (máx. 8)

### Preguntas que BLOQUEAN el inicio o la arquitectura

#### 1. Proveedor de voz y pronunciación ante la incertidumbre de Azure
- **Situación:** Azure for Students sigue en revisión y no hay confirmación escrita de elegibilidad en el concurso AWS; sin embargo, la pronunciación es requisito clave de v1 y Amazon Transcribe no hace evaluación fonética nativa.
- **Opciones:**
  - **A)** Esperar/usar **Azure Speech** (requiere suscripción activa antes del 1 de enero y asumir riesgo de elegibilidad).
  - **B) (Recomendada por este agente, pendiente de decisión)** Diseñar el núcleo desacoplado con **Amazon Transcribe + Amazon Polly** como opción basada en servicios AWS y conectar **Azure Pronunciation Assessment** si se resuelve su acceso y elegibilidad. Esta opción cambia el requisito inicial cuando omite evaluación acústica.
- **Efecto:** Permite proponer trabajo independiente de Azure, sujeto a validar el transporte de audio. La comparación de palabras reconocidas y el audio modelo no equivalen a evaluación fonética. La elegibilidad integral del proyecto sigue dependiendo de todos los requisitos del concurso.

#### 2. Presupuesto máximo autorizado y política de demo pública
- **Situación:** Los USD 20 fueron solo una estimación previa. Una demo pública abierta hasta el 12 de febrero puede consumir saldo si no tiene topes duros.
- **Opciones:**
  - **A) (Recomendada)** Autorizar tope de **USD 20–25 totales** con límites duros en código (máx. 2 turnos de IA/voz en vivo en Demo Pública sin registro + tour guiado con datos pre-calculados, y cuota diaria por usuario registrado).
  - **B)** Exigir registro obligatorio incluso para jueces (reduce costo, pero empeora la evaluación rápida de jueces).
- **Efecto:** Define la arquitectura de rate-limiting y si los jueces pueden probar la voz en 1 clic sin crear cuenta.

#### 3. Acceso real a AWS / Bedrock y licencia del repositorio
- **Situación:** La sesión AWS actual venció y el repositorio sigue privado sin licencia OSI.
- **Opciones:** Confirmar disponibilidad para re-autenticar el perfil `solutions-cards` en navegador, probar Bedrock (`us.amazon.nova-2-lite-v1:0`) y aprobar licencia **MIT** (recomendada) o **Apache 2.0** al hacer público el repo.
- **Efecto:** Desbloquea la creación de la app Amplify Gen 3 y cumple requisitos formales del concurso.

### Preguntas con VALOR PREDETERMINADO (podemos avanzar si no respondes ahora)

#### 4. Amplitud de habilidades en v1: ¿2 o 3 habilidades?
- **Valor predeterminado recomendado:** **2 habilidades completas** (*Presentarse según la vacante* y *Explicar un proyecto/problema técnico*), dejando *Justificar una decisión técnica* como ampliación opcional.
- **Efecto:** Libera ~2 días de desarrollo para pulir el bucle de voz, pronunciación y experiencia de inglés básico.

#### 5. Formato del CV en la primera versión
- **Valor predeterminado recomendado:** **Texto pegado + preguntas guiadas sin CV** en v1; dejar **subida de PDF** como ampliación opcional (procesada en memoria sin S3).
- **Efecto:** Evita complejidad de parseo de PDFs mal formateados y la necesidad de un bucket S3 externo a Amplify.

#### 6. Audio de ejemplo (TTS): ¿Amazon Polly o Web Speech API del navegador?
- **Valor predeterminado recomendado:** **Amazon Polly** (cacheado por texto en BD) para consistencia en todos los navegadores y calidad de voz en inglés.
- **Efecto:** Añade consumo facturado según el motor y los caracteres utilizados. Falta calcularlo con la cuota elegida y probar las voces y reproducción en los navegadores objetivo. Esta propuesta no establece un costo máximo demostrado.

#### 7. Nombre del producto, identidad visual y categoría `#social-good`
- **Valor predeterminado recomendado:** Mantener `Solutions-cards` como nombre técnico interno y usar un nombre visible claro (ej. **BridgeIT** o **TechSpeak Coach**), estética limpia de alto contraste enfocada en tarjetas de práctica, y categoría `#social-good` sustentada en la barrera lingüística de acceso al empleo remoto/internacional en TI.
- **Efecto:** Permite diseñar la landing y el guion del artículo/video desde el Hito 2.

#### 8. Perfil de usuario para el video de demostración (< 3 min)
- **Valor predeterminado recomendado:** Mostrar un caso de **QA / Soporte TI con inglés básico y sin CV** (demuestra mejor la inclusión `#social-good` y el rescate de experiencia en español que un perfil Senior con buen inglés).
- **Efecto:** Orienta los datos ficticios de la Demo Pública y el guion del video.

---

## 11. Supuestos y objeciones a recomendaciones anteriores

1. **Objeción al supuesto de «3 habilidades + PDF + Azure + Polly + S3» en 17 días:** Intentar todo junto en un stack nuevo (Amplify Gen 3 + Next 16.2 + Bedrock + Azure + Polly + PDF) pone en riesgo llegar con una demo estable el 15 de enero. **Recorte aplicado:** 2 habilidades, sin S3, PDF opcional en memoria, y fallback AWS-only para voz.
2. **Objeción a medir avance sin controlar el nivel de ayuda:** Comparar puntajes entre un intento con guion completo y otro sin ayuda genera una falsa sensación de progreso. **Corrección aplicada:** Toda métrica de progreso queda acoplada al `support_level_used` y el cierre exige una **pregunta nueva de transferencia**.
3. **Objeción a asumir salidas estructuradas garantizadas en Nova 2 Lite:** La documentación consultada no garantiza *structured outputs* nativos infalibles para esquemas complejos. **Corrección aplicada:** Esquemas JSON simples + validación estricta en servidor + reintento automático.
4. **Objeción a depender del navegador automatizado del entorno:** Falló en las pruebas previas; no debe formar parte del flujo de verificación ni de autenticación.
