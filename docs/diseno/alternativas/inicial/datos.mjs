// Datos ficticios. Las tres variantes comparten forma; el diseño no cambia entre ellas.
// En las frases, * marca las palabras clave. En revisión, [dicho, corrección] marca un fallo.

const demo = {
  persona: { nombre: "Daniela Ríos", rol: "Desarrolladora backend" },
  archivo: { nombre: "cv-daniela-rios.pdf", paginas: 2 },
  puesto: "Backend Engineer, remoto",
  vacante: "Backend Engineer (Remote, LATAM)\n\nYou will own our payments API, work with Node.js and PostgreSQL, and explain technical decisions to a distributed team.",
  hechos: [
    { texto: "Trabajo como desarrolladora backend desde 2021.", cv: "Desarrolladora backend, 2021 – actualidad", pagina: 1 },
    { texto: "Migré el servicio de pagos de un monolito a una API en Node.js.", cv: "Migración del servicio de pagos de un monolito a una API en Node.js.", pagina: 1, usar: true },
    { texto: "Las consultas eran lentas y añadí índices en PostgreSQL.", cv: "Creación de índices en PostgreSQL para consultas lentas.", pagina: 1, usar: true },
    { texto: "El equipo redujo el tiempo de respuesta.", duda: "Se redujo el tiempo de respuesta.", cv: "Participé en la reducción del tiempo de respuesta.", pagina: 1, usar: true },
  ],
  frases: ["I *migrated the *payments *service from a *monolith to a *Node.js *API.", "*Queries were *slow, so I *added *indexes in *PostgreSQL."],
  fraseExtra: "My *team *reduced the *response *time.",
  nueva: { en: "Why was the payments service slow, and what did you change?", es: "¿Por qué era lento el servicio de pagos y qué cambiaste?", frases: ["*Queries were *slow, so I *added *indexes in *PostgreSQL."] },
  revision: {
    titulo: "Se entiende qué hiciste. Corrige dos verbos.",
    dicho: ["I", ["migrate", "migrated"], "the payments service from a monolith to a Node.js API. Queries", ["was", "were"], "slow, so I added indexes in PostgreSQL."],
    fallos: [["I migrate", "I migrated", "El proyecto ya terminó, así que va en pasado."], ["Queries was slow", "Queries were slow", "«Queries» es plural."]],
    ideas: [["Qué migraste", true], ["Qué problema había y qué hiciste", true], ["Qué consiguió el equipo. No apareció en tu respuesta.", false]],
  },
  sonido: { foco: "migrated", silabas: "mi-gra-ted", pista: "Son tres sílabas. La última se oye: «tid».", palabras: [["I", 1], ["migrated", 0], ["the", 1], ["payments", 1], ["service", 1], ["to", 1], ["a", 1], ["Node.js", -1], ["API.", 1]] },
  intentos: [["Primero", "Frase completa", "2 de 3"], ["Segundo", "Palabras clave", "3 de 3"], ["Pregunta nueva", "Sin pistas", "2 de 2"]],
  repasos: [
    { titulo: "Explicar un proyecto", cuando: "Hoy, lunes 18 de enero, sin pistas. La última vez usaste palabras clave.", hoy: true, ir: "pregunta-nueva" },
    { titulo: "Presentarte", cuando: "Miércoles 20 de enero, con palabras clave.", ir: "practica" },
    { titulo: "3 fallos de tu conversación con ChatGPT", cuando: "Lunes 25 de enero, con palabras clave.", ir: "agente-practica" },
  ],
  oral: [["7 ene", 0], ["8 ene", 1], ["11 ene", 1]],
  escrita: [["4 ene", 0], ["5 ene", 0], ["8 ene", 1]],
  agente: {
    fallos: [
      ["I work there since 2021.", "I have worked there since 2021.", "Empezó en 2021 y sigue hoy, así que va con «have worked».", "Gramática"],
      ["It depends of the query.", "It depends on the query.", "En inglés se dice «depend on».", "Gramática"],
      ["I put indexes for the slow queries.", "I added indexes to speed up slow queries.", "«Add indexes» es lo habitual y «to speed up» explica para qué.", "Vocabulario"],
      ["indexes", "indexes", "La última sílaba no se entendió.", "Pronunciación"],
    ],
    falto: ["El equipo redujo el tiempo de respuesta."],
    tarea: "Di que trabajas ahí desde 2021",
    frase: "I *have *worked there *since 2021.",
  },
};

const LARGO = "authentication-and-authorization-service";
const peor = {
  persona: { nombre: "María Fernanda Wiśniewska-Kowalczyk de la Cruz", rol: "Ingeniera principal de confiabilidad de plataformas e infraestructura distribuida" },
  archivo: { nombre: "CV_Wisniewska-Kowalczyk_2026_FINAL_revisado_v12_aprobado_por_recursos_humanos.pdf", paginas: 10 },
  puesto: "Senior Staff Site Reliability Engineer, Platform Infrastructure & Developer Experience (Remote, LATAM)",
  vacante: "Senior Staff Site Reliability Engineer, Platform Infrastructure & Developer Experience (Remote, LATAM)\n\n" + "You will lead incident response, define service level objectives, and partner with product teams across six time zones. ".repeat(9) + "\n\nhttps://jobs.example.com/platform/senior-staff-site-reliability-engineer?team=developer-experience&location=latam",
  hechos: [
    { texto: "QA.", cv: "QA", pagina: 1 },
    { texto: `Coordiné la migración sin interrupciones de ${LARGO} a Kubernetes en tres regiones, junto con los equipos de seguridad, plataforma y soporte.`, cv: `Migración sin interrupciones de ${LARGO} a Kubernetes en tres regiones, junto con seguridad, plataforma y soporte.`, pagina: 3, usar: true },
    { texto: "Documenté el proceso en https://git.example.com/platform/runbooks/blob/main/migraciones/2024/authentication-and-authorization-service.md.", cv: "Documentación: https://git.example.com/platform/runbooks/blob/main/migraciones/2024/authentication-and-authorization-service.md", pagina: 4, usar: true },
    { texto: "Corregí una vulnerabilidad donde <script>alert(1)</script> se guardaba en los comentarios.", cv: "Corrección de XSS: <script>alert(1)</script> & variantes", pagina: 5, usar: true },
    { texto: "El equipo redujo el tiempo de recuperación ante incidentes.", duda: "Se redujo el tiempo de recuperación ante incidentes en todos los servicios críticos de la compañía.", cv: "Participé en la reducción del tiempo de recuperación ante incidentes en todos los servicios críticos.", pagina: 5, usar: true },
    { texto: "El equipo creó los objetivos de nivel de servicio.", duda: "Se crearon los objetivos de nivel de servicio.", cv: "Colaboré con los objetivos de nivel de servicio.", pagina: 6 },
    ...["Administré clústeres de Kubernetes.", "Automaticé despliegues con Terraform.", "Hice guardias rotativas.", "Formé a dos personas del equipo.", "Migré paneles a Grafana.", "Escribí pruebas de carga.", "Revisé permisos de acceso.", "Presenté los resultados cada trimestre."].map((t, i) => ({ texto: t, cv: t, pagina: 7 + Math.floor(i / 2) })),
  ],
  frases: [`I *coordinated the *zero-downtime *migration of our *${LARGO} to *Kubernetes across *three *regions while *security, *platform and *support *teams kept *serving *customers.`, "We *documented every *rollback *step, so the *on-call *engineers could *recover the *service without *waiting for *us."],
  fraseExtra: "As a *team, we *reduced the *time it *took to *recover from *incidents in *all of our *critical *services.",
  nueva: { en: "If the authentication and authorization service had failed in one of the three regions during the migration, how would your team have noticed, and what would you have done first?", es: "Si el servicio de autenticación y autorización hubiera fallado en una de las tres regiones durante la migración, ¿cómo lo habría notado tu equipo y qué habrías hecho primero?", frases: ["We *documented every *rollback *step, so the *on-call *engineers could *recover the *service."] },
  revision: {
    titulo: "Se entiende la migración. Corrige tres verbos y una preposición.",
    dicho: ["I", ["coordinate", "coordinated"], `the zero-downtime migration of our ${LARGO} to Kubernetes across three regions while security, platform and support teams`, ["keep serve", "kept serving"], "customers. We", ["documents", "documented"], "every rollback step, so the on-call engineers could recover the service without waiting", ["to us", "for us"], "."],
    fallos: [["I coordinate the zero-downtime migration", "I coordinated the zero-downtime migration", "El proyecto ya terminó, así que va en pasado."], ["support teams keep serve customers", "support teams kept serving customers", "Después de «keep» el siguiente verbo termina en «-ing». En pasado, «keep» cambia a «kept»."], ["We documents", "We documented", "Va en pasado."], ["waiting to us", "waiting for us", "Se dice «wait for»."]],
    ideas: [["Qué servicio migraste y en cuántas regiones", true], ["Qué equipos participaron sin dejar de atender a clientes", true], ["Cómo documentaste cada paso para volver atrás", true], ["Qué consiguió el equipo al reducir el tiempo de recuperación ante incidentes. No apareció en tu respuesta.", false], ["Dónde quedó la documentación. No apareció en tu respuesta.", false]],
  },
  sonido: { foco: "authorization", silabas: "au-tho-ri-za-tion", pista: "Son cinco sílabas. La fuerza va en la cuarta: «za».", palabras: [["I", 1], ["coordinated", 0], ["the", 1], ["zero-downtime", -1], ["migration", 1], ["of", 1], ["our", 1], [LARGO, 0], ["to", 1], ["Kubernetes", -1], ["across", 1], ["three", 0], ["regions.", 1]] },
  intentos: [["Primero", "Frase completa", "3 de 5"], ["Segundo", "Frase completa", "0 de 5"], ["Tercero", "Palabras clave", "5 de 5"], ["Pregunta nueva", "Palabras clave", "1 de 4"]],
  repasos: [
    { titulo: "Explicar un proyecto", cuando: "Atrasado 12 días, con frase completa. La última vez usaste la frase completa y no contaste qué consiguió el equipo al reducir el tiempo de recuperación.", hoy: true, ir: "pregunta-nueva" },
    { titulo: "Presentarte", cuando: "Hoy, miércoles 30 de septiembre, con palabras clave.", hoy: true, ir: "practica" },
    { titulo: "1 fallo de tu conversación con Gemini", cuando: "Hoy, miércoles 30 de septiembre, sin pistas.", hoy: true, ir: "agente-practica" },
    { titulo: "5 fallos de tu conversación con ChatGPT", cuando: "Mañana, jueves 1 de octubre, con palabras clave.", ir: "agente-practica" },
  ],
  oral: [["28 ago", 0], ["29 ago", 0], ["1 sep", 1], ["8 sep", 2], ["9 sep", 0], ["12 sep", 1], ["19 sep", 2], ["20 sep", 2], ["30 sep", 1]],
  escrita: [["28 ago", 2]],
  agente: {
    fallos: [
      [`I am the responsible of the ${LARGO} since three years.`, `I have been responsible for the ${LARGO} for three years.`, "Empezó hace tres años y sigue hoy, así que va con «have been». Se dice «responsible for» y, con una duración, «for three years».", "Gramática"],
      ["We had a problem.", "We had an outage.", "«Outage» es la palabra exacta cuando un servicio deja de responder.", "Vocabulario"],
      ["<b>bold</b> & **markdown**", "I fixed a cross-site scripting bug.", "Di el nombre del problema en vez de leer el código.", "Claridad"],
      ["No.", "Not yet.", "Suena menos cortante.", "Claridad"],
      ["Kubernetes", "Kubernetes", "Tu agente no entendió la palabra en dos ocasiones.", "Pronunciación"],
    ],
    falto: ["El equipo redujo el tiempo de recuperación ante incidentes.", "Documenté el proceso en https://git.example.com/platform/runbooks/blob/main/migraciones/2024/authentication-and-authorization-service.md."],
    tarea: `Di que llevas tres años a cargo de ${LARGO}`,
    frase: `I *have *been *responsible *for the *${LARGO} for *three *years.`,
  },
};

const vacio = {
  ...demo,
  archivo: null,
  vacante: "",
  hechos: [],
  repasos: [],
  oral: [],
  escrita: [],
  revision: { ...demo.revision, titulo: "Contaste todo y no hay nada que corregir.", dicho: ["I migrated the payments service from a monolith to a Node.js API. Queries were slow, so I added indexes in PostgreSQL. My team reduced the response time."], fallos: [], ideas: demo.revision.ideas.map(([t]) => [t.split(".")[0], true]) },
  agente: { ...demo.agente, fallos: [demo.agente.fallos[3]], falto: [] },
};

export const variantes = { demo, peor, vacio };
