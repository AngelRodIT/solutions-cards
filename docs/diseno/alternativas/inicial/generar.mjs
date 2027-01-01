// Genera prototipo.html (navegable, con datos demo/peor/vacío) y pantallas/ (estáticas, para Figma).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { variantes } from "./datos.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "estilos.css"), "utf8");
const js = readFileSync(join(here, "prototipo.js"), "utf8");
const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap">`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n = (x, uno, varios) => `${x} ${x === 1 ? uno : varios}`;
const svg = (d, c = "currentColor", s = 20) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  mic: (c, s) => svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', c, s),
  play: (c, s) => svg('<path d="M7 4.5v15l12-7.5z"/>', c, s),
  check: (c, s) => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', c, s),
  miss: (c, s) => svg('<circle cx="12" cy="12" r="8"/>', c, s),
  file: (c, s) => svg('<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>', c, s),
  warn: (c, s) => svg('<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>', c, s),
};

const NIVELES = ["Frase completa", "Palabras clave", "Sin pistas"];
const MODOS = ["full", "keys", "none"];

// El texto siempre está en la página; el nivel decide qué palabras se ven.
const say = (texto) => `<p class="say" lang="en">${texto.split(" ").map((w) => {
  const key = w.startsWith("*");
  return `<span class="w${key ? " k" : ""}"><span class="t">${esc(key ? w.slice(1) : w)}</span></span>`;
}).join(" ")}</p>`;
const frases = (lista, modo, ciega) => `<div class="frases" data-mode="${modo}"${ciega ? " data-ciega" : ""}>${lista.map(say).join("")}</div>`;
const pista = (lista, modo) => `<div class="frases" data-mode="${modo}">${lista.map(say).join("")}</div>`;
const seg = (i) => `<div class="seg" role="group" aria-label="Nivel de apoyo" data-seg style="--i:${i}">${NIVELES.map((l, k) => `<button type="button" data-modo="${MODOS[k]}" aria-pressed="${k === i}">${l}</button>`).join("")}<div class="seg-on" aria-hidden="true">${NIVELES.map((l) => `<span>${l}</span>`).join("")}</div></div>`;
const vista = (i) => `<p class="small muted" data-vista>Ayuda que viste en este intento: <b>${NIVELES[i].toLowerCase()}</b></p>`;

const barras = (cls) => `<div class="bars ${cls}">${Array.from({ length: 56 }, (_, i) => `<i style="height:${Math.round(8 + 34 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23 + 0.6)))}px"></i>`).join("")}</div>`;
const onda = (pct) => `<div class="wave" aria-hidden="true" style="--fin:${100 - pct}%">${barras("off")}${barras("on")}</div>`;
const grabar = (t, max, ir, escribir = true) => `<div class="rec" data-rec data-max="${max}"><button class="mic" type="button" aria-label="Volver a grabar">${I.mic("#ffffff", 28)}<span class="stop" aria-hidden="true"></span></button>${onda(t / max * 100)}<span class="time" role="timer"><span data-t>0:${String(t).padStart(2, "0")}</span> / ${Math.floor(max / 60)}:${String(max % 60).padStart(2, "0")}</span></div>
  <div class="row cta"><a class="btn" href="#${ir}">Enviar respuesta</a><button class="btn sec" type="button">${I.play()}Escucharme</button>${escribir ? '<a class="link" href="#sin-microfono">Prefiero escribir</a>' : ""}</div>`;

const top = (on) => `<header class="top"><div class="wrap">
  <a class="brand" href="#inicio"><span class="mark" aria-hidden="true">SC</span>Solutions-cards</a>
  ${on === "none" ? "" : `<nav class="nav" aria-label="Principal"><a href="#habilidad"${on === "p" ? ' class="on" aria-current="page"' : ""}>Practicar</a><a href="#progreso"${on === "r" ? ' class="on" aria-current="page"' : ""}>Repasos y progreso</a></nav>`}
  <div class="guest">${on === "none" ? '<a class="link" href="#cuenta">Entrar</a>' : '<span class="who">Sesión de invitado</span><a class="link" href="#cuenta">Guardar historial</a>'}</div>
</div></header>`;
const PASOS = ["Objetivo", "Hechos", "Práctica", "Repaso"];
const pasos = (i) => `<ol class="steps" aria-label="Avance">${PASOS.map((s, k) => `<li${k < i ? ' class="done"' : k === i ? ' class="now" aria-current="step"' : ""}>${s}</li>`).join("")}</ol>`;
const page = (on, body) => `${top(on)}<main class="main"><div class="wrap">${body}</div></main>`;
const PROYECTO = "Tell me about a project you worked on.";

function pantallas(D) {
  const listos = D.hechos;
  const dudas = D.hechos.filter((h) => h.duda);
  const claros = D.hechos.filter((h) => !h.duda);
  const usados = D.hechos.filter((h) => h.usar);
  const voz = (f) => f[3] === "Pronunciación";
  const elegidos = D.agente.fallos.filter((f) => !voz(f)).length;

  const hechosAside = `<aside class="aside"><h3>Hechos que puedes usar</h3>${usados.length ? `<ul>${usados.map((h) => `<li>${esc(h.texto)}</li>`).join("")}</ul>` : '<p class="small muted">Aún no has confirmado ninguno.</p>'}<a class="link small" href="#hechos">${listos.length > usados.length ? `Ver los ${listos.length} hechos` : "Editar hechos"}</a></aside>`;

  const cvVista = `<div class="paper"><p><b>${esc(D.persona.nombre)}</b><br>${esc(D.persona.rol)}</p><p><b>Experiencia</b></p>`;
  const hechosPage = (done) => {
    const ok = (h) => `<li><p class="strong">${esc(h.texto)}</p><p class="small muted">CV, página ${h.pagina}.${h.duda ? " Lo hizo el equipo." : ""} <a class="tap" href="#hechos">Editar</a></p></li>`;
    if (!D.hechos.length) return page("p", `<div class="stack-l narrow">${pasos(1)}<div class="stack-s"><h1>Cuéntanos qué has hecho</h1><p class="lead">No hay hechos todavía. Responde en español y los convertimos en frases para tu entrevista.</p></div>
      <label class="field" for="cuenta-hecho">¿En qué proyecto trabajaste hace poco?<textarea class="input" id="cuenta-hecho" rows="4" placeholder="Ejemplo: cambié el sistema de pagos a una API nueva"></textarea></label><div class="row cta"><a class="btn" href="#hechos">Añadir hecho</a><a class="btn sec" href="#objetivo">Subir un CV</a></div></div>`);
    return page("p", `<div class="stack-l">${pasos(1)}
      <div class="stack-s"><h1>¿Esto es lo que hiciste?</h1><p class="lead">Solo usaremos los hechos que confirmes.</p></div>
      <div class="cols-src"><section class="stack src"><div class="row between"><h2>Tu CV</h2><button class="btn sec sm" type="button">Corregir texto</button></div>
        ${cvVista}${D.hechos.map((h) => `<p><mark${h.duda && !done ? ' class="ask"' : ""}>${esc(h.cv)}</mark></p>`).join("")}</div></section>
      <section class="stack" style="gap:24px">
        ${done || !dudas.length ? "" : `<div class="stack"><h2>${dudas.length === 1 ? "Falta una respuesta" : `Faltan ${dudas.length} respuestas`}</h2><ul class="facts panel ask">${dudas.map((h) => `<li><p class="strong">${esc(h.duda)}</p><p class="small">Tu CV no aclara quién lo hizo.</p><div class="row"><button class="btn sec sm" type="button">Lo hice yo</button><a class="btn sec sm" href="#hechos-confirmados">Fue del equipo</a><button class="btn quiet sm" type="button">Descartar</button></div></li>`).join("")}</ul></div>`}
        <div class="stack"><div class="row between"><h2>Confirmados</h2><span class="small muted">${done ? listos.length : claros.length} de ${listos.length}</span></div><ul class="facts panel">${(done ? listos : claros).map(ok).join("")}</ul></div>
        ${done ? '<div class="row cta"><a class="btn" href="#habilidad">Elegir qué practicar</a><button class="btn sec" type="button">Añadir un hecho</button></div>' : `<p class="muted">Responde o descarta ${dudas.length === 1 ? "el hecho pendiente" : `los ${dudas.length} hechos pendientes`} para continuar.</p>`}
      </section></div></div>`);
  };

  const sinHechos = page("p", `<div class="stack-l">${pasos(2)}<div class="stack-s"><h1>Primero confirma un hecho</h1><p class="lead">Las frases salen de lo que hiciste de verdad. Con un hecho ya puedes empezar.</p></div><div class="row cta"><a class="btn" href="#hechos">Añadir un hecho</a></div></div>`);
  const practica = (i, { pie, lista, ir, t, guia }) => !usados.length ? sinHechos : page("p", `<div class="stack-l">${pasos(2)}<div class="cols-main"><section class="stack" style="gap:28px" data-practica data-max="${i}">
    <div class="stack-s"><p class="small muted">${pie}</p><h1 class="question" lang="en">${PROYECTO}</h1><p class="muted">${guia}</p></div>
    ${seg(i)}<div class="panel stack" style="gap:24px">${frases(lista, MODOS[i])}${vista(i)}${grabar(t, 60, ir)}</div></section>${hechosAside}</div></div>`);

  const texto = (mic, { i = 0, q = PROYECTO, guia = "", lista = D.frases, ir = "revision-escrita", ciega = false } = {}) => !usados.length ? sinHechos : page("p", `<div class="stack-l">${pasos(2)}<div class="cols-main"><section class="stack" style="gap:28px" data-practica data-max="${i}">
    <div class="stack-s"><h1 class="question" lang="en">${esc(q)}</h1>${guia ? `<p class="muted">${esc(guia)}</p>` : ""}</div>
    ${i ? "" : mic ? `<div class="msg warn" role="status">${I.warn(undefined, 24)}<div class="stack-s"><h3>No podemos usar tu micrófono</h3><p>Permítelo en los ajustes del navegador o sigue por texto. Este intento contará como práctica escrita y no tendrá pronunciación.</p></div></div>` : `<div class="msg info" role="status"><div class="stack-s"><h3>La práctica oral aún no está disponible</h3><p>Puedes completar todo el recorrido por escrito. Tu avance se guardará como práctica escrita.</p></div></div>`}
    ${seg(i)}<div class="panel stack" style="gap:20px">${ciega ? '<p class="muted" data-solo-none>Responde con tus palabras. Si abres una ayuda, la anotamos en este intento.</p>' : ""}${frases(lista, MODOS[i], ciega)}${vista(i)}<label class="field" for="resp">Tu respuesta en inglés<textarea class="input en-input" id="resp" rows="5" lang="en">${i ? "" : esc(D.frases[0].replaceAll("*", ""))}</textarea></label>
      <div class="row cta"><a class="btn" href="#${ir}">Enviar respuesta</a>${mic ? '<a class="btn sec" href="#practica">Probar el micrófono</a>' : ""}</div></div></section>${hechosAside}</div></div>`);

  const revision = (escrita) => {
    const R = D.revision, si = R.ideas.filter(([, v]) => v).length;
    return page("p", `<div class="stack-l">${pasos(2)}<div class="cols-main"><section class="stack" style="gap:28px">
    <div class="stack-s"><p class="small muted">Primer intento ${escrita ? "escrito" : "oral"}, con la frase completa a la vista</p><h1>${esc(R.titulo)}</h1></div>
    <div class="panel stack"><div class="row between"><h2>${escrita ? "Lo que escribiste" : "Lo que dijiste"}</h2>${escrita ? "" : `<button class="btn sec sm" type="button">${I.play(undefined, 16)}Escucharme</button>`}</div>
      <p class="transcript" lang="en">${R.dicho.map((d) => (Array.isArray(d) ? `<del>${esc(d[0])}</del> <ins>${esc(d[1])}</ins>` : esc(d))).join(" ").replace(" .", ".")}</p>${escrita ? "" : '<p class="small muted">¿La transcripción no coincide? <a class="tap" href="#revision">Corregirla</a></p>'}</div>
    ${R.fallos.length ? `<div class="stack-s"><h2>Para el próximo intento</h2>${R.fallos.map(([a, b, p]) => `<div class="fix"><p class="en muted" lang="en"><span class="sr">Dijiste: </span>${esc(a)}</p><p class="en strong" lang="en"><span class="sr">Mejor: </span>${esc(b)}</p><p class="small muted why">${esc(p)}</p></div>`).join("")}</div>` : ""}
    <div class="row cta">${escrita ? '<a class="btn" href="#reintento-escrito">Reintentar con palabras clave</a>' : '<a class="btn" href="#pronunciacion">Practicar pronunciación</a><a class="btn sec" href="#reintento">Reintentar con palabras clave</a>'}</div></section>
    <aside class="aside"><h3>Ideas que comunicaste: ${si} de ${R.ideas.length}</h3><ul class="ideas">${R.ideas.map(([t, v]) => `<li>${v ? I.check("#166534") : I.miss("#64748b")}<span>${esc(t)}</span></li>`).join("")}</ul></aside></div></div>`);
  };

  const resultado = (escrita) => page("p", `<div class="stack-l">${pasos(3)}<div class="cols-main"><section class="stack" style="gap:28px">
    <div class="stack-s"><h1>Respondiste una pregunta nueva</h1><p class="lead">${D.intentos.at(-1)[1] === "Sin pistas" ? "Lo hiciste sin pistas." : "La próxima vez prueba con menos ayuda."}</p></div>
    <div class="panel"><table class="att"><thead><tr><th scope="col">Intento ${escrita ? "escrito" : "oral"}</th><th scope="col">Ayuda que viste</th><th scope="col">Ideas</th></tr></thead><tbody>${D.intentos.map(([a, b, c]) => `<tr><th scope="row">${a}</th><td>${b}</td><td class="num">${c}</td></tr>`).join("")}</tbody></table></div>
    <div class="row cta"><a class="btn" href="#habilidad">Practicar presentación</a><a class="btn sec" href="#progreso">Ver mis repasos</a></div></section>
    <aside class="aside panel"><h2>Vuelve mañana</h2><p>Viernes 8 de enero: explicar un proyecto, con palabras clave.</p><p class="small muted">Si te sale bien, el siguiente será 3 días después.</p><a class="btn sec" href="#cuenta">Guardar historial en una cuenta</a><p class="small muted">Sin cuenta, tus repasos siguen en este navegador.</p></aside></div></div>`);

  const ayuda = (titulo, dias, cls) => {
    const u = dias.slice(-5);
    return `<div class="panel stack"><h3>${titulo}</h3>${u.length ? `<div class="help" role="img" aria-label="${u.map(([d, v]) => `${d}: ${NIVELES[v].toLowerCase()}`).join("; ")}">${NIVELES.map((l, r) => `<span>${l}</span>${Array.from({ length: 5 }, (_, k) => `<span class="d">${u[k]?.[1] === r ? `<i class="dot${cls}"></i>` : ""}</span>`).join("")}`).join("")}<span></span>${Array.from({ length: 5 }, (_, k) => `<span class="day">${u[k]?.[0] ?? ""}</span>`).join("")}</div>` : '<p class="muted">Aparecerá aquí cuando termines un intento.</p>'}</div>`;
  };
  const hoy = D.repasos.filter((r) => r.hoy), luego = D.repasos.filter((r) => !r.hoy);
  const repaso = (r, i) => `<li class="due"><div><h3>${esc(r.titulo)}</h3><p class="muted">${esc(r.cuando)}</p></div><a class="${r.hoy ? `btn${i ? " sec" : ""}` : "link tap"}" href="#${r.ir}">${r.hoy ? "Repasar ahora" : "Practicar antes"}</a></li>`;

  const mensaje = `Actúa como entrevistador para este puesto: ${D.puesto}. Hazme la entrevista en inglés, por voz, con una pregunta a la vez y frases cortas.

Usa solo estos hechos sobre mí:
${listos.map((h) => `- ${h.texto}`).join("\n")}

Si me bloqueo, dame una pista corta. Deja las correcciones para el final.

Cuando diga «terminamos», escribe hasta 5 fallos con este formato. No incluyas frases que no dije.

SOLUTIONS-CARDS 1
DIJE: mi frase exacta
MEJOR: la frase corregida
POR QUÉ: explicación breve en español
TIPO: gramática, vocabulario, claridad o pronunciación

Al final, añade una línea por cada hecho que no conté:
FALTÓ: el hecho`;
  const resumen = "SOLUTIONS-CARDS 1\n\n" + D.agente.fallos.map(([d, m, p, t]) => `DIJE: ${d}\nMEJOR: ${m}\nPOR QUÉ: ${p}\nTIPO: ${t.toLowerCase()}`).join("\n\n") + D.agente.falto.map((f) => `\n\nFALTÓ: ${f}`).join("");
  const fallo = (f, i) => {
    const [d, m, p, t] = f, v = voz(f);
    return `<li class="pick"><input type="checkbox" id="fallo-${i}" data-fallo${v ? "" : " checked"}><div class="stack-s"><div class="pick-head"><label for="fallo-${i}" class="en" lang="en">${esc(m)}</label><span class="tag${v ? " warn" : ""}">${v ? "Opinión de tu agente" : t}</span></div>${v ? "" : `<p class="small muted">Dijiste: <span class="en said" lang="en">${esc(d)}</span></p>`}<p class="small">${v ? "Pronunciación. " : ""}${esc(p)}${v ? ' <a class="tap" href="#pronunciacion">Medirla en una frase guiada</a>' : ""}</p></div></li>`;
  };
  const S = D.sonido;

  return {
    inicio: ["Inicio", `${top("none")}<main class="main"><div class="wrap stack-l">
      <section class="hero"><div class="stack" style="gap:24px"><h1>Cuenta tu experiencia en inglés sin quedarte en blanco</h1>
        <p class="lead">Practica para una vacante real de TI con lo que ya hiciste. Empiezas leyendo la frase completa y terminas diciéndola por tu cuenta.</p>
        <div class="row cta"><a class="btn" href="#objetivo">Probar sin cuenta</a><a class="btn sec" href="#hechos">Usar un CV de ejemplo</a></div>
        <p class="small muted">No pedimos correo ni contraseña. Tu preparación se guarda en este navegador.</p></div>
        <ol class="panel ladder">${NIVELES.map((l, i) => `<li><span class="small muted">${l}</span>${pista([variantes.demo.frases[0]], MODOS[i])}</li>`).join("")}</ol></section>
      <section class="stack" style="margin-top:32px"><h2>Qué vas a practicar</h2><div class="cols2">
        <div class="stack-s"><h3>Presentarte</h3><p class="en" lang="en" style="font-size:21px">“Tell me about yourself.”</p><p class="muted">Quién eres, qué haces y por qué encajas en el puesto.</p></div>
        <div class="stack-s"><h3>Explicar un proyecto</h3><p class="en" lang="en" style="font-size:21px">“${PROYECTO}”</p><p class="muted">El problema, lo que hiciste tú y lo que cambió.</p></div></div></section></div></main>`],

    objetivo: ["CV y vacante", page("p", `<div class="stack-l">${pasos(0)}<h1>¿Para qué puesto te preparas?</h1>
      <div class="cols2"><section class="stack"><h2>Tu CV</h2>
        ${D.archivo ? `<div class="file">${I.file("#0369a1", 28)}<div><p class="strong mid" title="${esc(D.archivo.nombre)}"><span>${esc(D.archivo.nombre.slice(0, -12))}</span><span>${esc(D.archivo.nombre.slice(-12))}</span></p><p class="small muted">${n(D.archivo.paginas, "página", "páginas")}. Texto leído.</p></div><span class="tag ok">${I.check(undefined, 14)}Listo</span></div><div class="row"><a class="btn sec sm" href="#pdf-escaneado">Cambiar archivo</a></div>` : `<div class="drop">${I.file("#475569", 32)}<p class="strong">Arrastra tu CV aquí</p><button class="btn sm" type="button">Elegir archivo</button></div>`}
        <p class="small muted">PDF con texto seleccionable, hasta 5 MB y 10 páginas. Leemos el archivo en tu navegador y no lo guardamos.</p>
        <p class="small">¿No tienes CV? <a class="tap" href="#hechos">Responder preguntas en español</a></p></section>
      <section class="stack"><h2>La vacante</h2><div class="seg two" role="group" aria-label="Cómo añadir la vacante" data-seg style="--i:0;--n:2"><button type="button" aria-pressed="true">Pegar vacante</button><button type="button" aria-pressed="false">Escribir puesto</button><div class="seg-on" aria-hidden="true"><span>Pegar vacante</span><span>Escribir puesto</span></div></div>
        <label class="field" for="vac">Texto de la vacante<textarea class="input" id="vac" rows="7" placeholder="Pega aquí el texto completo de la oferta">${esc(D.vacante)}</textarea></label></section></div>
      <div class="row cta"><a class="btn" href="#hechos"${D.archivo ? "" : ' aria-disabled="true"'}>${D.archivo ? "Revisar mis hechos" : "Sube tu CV para continuar"}</a></div></div>`)],

    "pdf-escaneado": ["Aviso: PDF escaneado", page("p", `<div class="stack-l">${pasos(0)}<h1>¿Para qué puesto te preparas?</h1><section class="stack narrow" style="margin-left:0"><h2>Tu CV</h2>
      <div class="msg error" role="alert">${I.warn(undefined, 24)}<div class="stack-s"><h3>No encontramos texto en ${esc(D.archivo?.nombre ?? "cv-escaneado.pdf")}</h3><p>Parece una imagen escaneada. Exporta tu CV como PDF desde Word, Google Docs o LinkedIn y vuelve a subirlo.</p></div></div>
      <div class="drop">${I.file("#475569", 32)}<p class="strong">Arrastra otro PDF aquí</p><a class="btn sm" href="#objetivo">Elegir archivo</a><p class="small muted">PDF con texto seleccionable, hasta 5 MB y 10 páginas</p></div>
      <p>También puedes <a href="#hechos">responder preguntas en español</a> y seguir sin CV.</p></section></div>`)],

    hechos: ["Hechos: falta una respuesta", hechosPage(false)],
    "hechos-confirmados": ["Hechos confirmados", hechosPage(true)],

    habilidad: ["Elegir habilidad", page("p", `<div class="stack-l">${pasos(2)}<div class="stack-s"><h1>¿Qué quieres practicar primero?</h1><p class="lead">${esc(D.puesto)}. Las dos usan tus hechos confirmados.</p></div>
      <div class="cols2">
        <section class="panel stack skill"><h2>Presentarte</h2><p class="question" lang="en">Tell me about yourself.</p><p class="muted">Quién eres, qué haces y por qué encajas.</p><div class="row cta"><a class="btn sec" href="#practica">Practicar presentación</a></div></section>
        <section class="panel stack skill"><h2>Explicar un proyecto</h2><p class="question" lang="en">${PROYECTO}</p><p class="muted">${usados.length ? `Usa ${n(usados.length, "hecho confirmado", "hechos confirmados")}.` : "Primero confirma un hecho."}</p><div class="row cta"><a class="btn" href="#${usados.length ? "practica" : "hechos"}">${usados.length ? "Practicar proyecto" : "Añadir un hecho"}</a></div></section></div>
      <ul><li class="due"><div><h3>¿Ya conversas con una IA?</h3><p class="muted">Practica por voz con ChatGPT, Claude, Gemini o Grok y trae aquí lo que falló.</p></div><a class="link tap" href="#agente">Usar mi agente</a></li></ul></div>`)],

    practica: ["Práctica: frase completa", practica(0, { pie: "Explicar un proyecto, primer intento", lista: D.frases, ir: "revision", t: 18, guia: "Cuéntame de un proyecto en el que trabajaste." })],
    revision: ["Revisión oral", revision(false)],

    pronunciacion: ["Pronunciación y entonación", page("p", `<div class="stack-l">${pasos(2)}<div class="cols-main"><section class="stack" style="gap:28px">
      <div class="stack-s"><p class="small muted">Frase guiada de tu respuesta</p><h1>Repite «${esc(S.foco)}» y vuelve a grabar</h1></div>
      <div class="panel stack" style="gap:24px"><div class="row between"><h2>Pronunciación</h2><button class="btn sec sm" type="button">${I.play(undefined, 16)}Escuchar ejemplo</button></div>
        <p class="say" lang="en">${S.palabras.map(([w, v]) => `<span class="w ${v === 1 ? "clear" : v === 0 ? "again" : "none"}">${esc(w)}</span>`).join(" ")}</p>
        <div class="legend"><span><i style="border-color:#15803d"></i>Se entiende</span><span><i class="thick"></i>Practicar</span><span><i style="border-top-style:dashed"></i>No se pudo medir</span></div>
        <p><b lang="en" class="en" style="font-size:19px">${esc(S.silabas)}</b><br><span class="muted">${esc(S.pista)}</span></p>
        ${grabar(5, 15, "pronunciacion", false).split("\n")[0]}</div>
      <div class="panel stack"><h2>Entonación</h2><p>Tu voz sube al final. En una afirmación suele bajar.</p>
        <svg viewBox="0 0 640 150" width="100%" role="img" aria-label="La línea del ejemplo baja al final y la tuya sube"><path d="M10 92 C80 40 130 46 190 72 S320 44 390 62 S540 84 630 128" fill="none" stroke="#64748b" stroke-width="3" stroke-dasharray="7 7"/><path d="M10 100 C80 60 140 62 200 82 S330 66 400 80 S540 74 630 30" fill="none" stroke="#0369a1" stroke-width="4"/></svg>
        <div class="legend"><span><i style="border-top-style:dashed"></i>Ejemplo</span><span><i style="border-color:#0369a1"></i>Tu voz</span></div></div>
      <div class="row cta"><a class="btn" href="#reintento">Seguir con palabras clave</a></div></section>
      <aside class="aside"><h3>Qué mide esta práctica</h3><p class="small muted">Medimos por separado cómo suenan las palabras y cómo sube o baja tu voz, solo en esta frase. No es una nota de tu nivel de inglés.</p><p class="small muted">No guardamos el audio.</p></aside></div></div>`)],

    reintento: ["Reintento: palabras clave", practica(1, { pie: "Explicar un proyecto, segundo intento", lista: [...D.frases, D.fraseExtra], ir: "pregunta-nueva", t: 24, guia: "Añade esta vez qué consiguió el equipo." })],

    "pregunta-nueva": ["Pregunta nueva: sin pistas", page("p", `<div class="stack-l">${pasos(2)}<div class="cols-main"><section class="stack" style="gap:28px" data-practica data-max="2">
      <div class="stack-s"><p class="small muted">Pregunta nueva sobre el mismo proyecto</p><h1 class="question" lang="en">${esc(D.nueva.en)}</h1><details class="muted"><summary>Ver en español</summary><p>${esc(D.nueva.es)}</p></details></div>
      ${seg(2)}<div class="panel stack" style="gap:24px"><p class="muted" data-solo-none>Responde con tus palabras. Si abres una ayuda, la anotamos en este intento.</p>${frases(D.nueva.frases, "none", true)}${vista(2)}${grabar(21, 60, "resultado")}</div></section>
      <aside class="aside"><h3>Puedes responderla</h3><p class="small muted">La respuesta está en los hechos que confirmaste.</p></aside></div></div>`)],

    "sin-microfono": ["Aviso: micrófono bloqueado", texto(true)],
    "voz-pendiente": ["Práctica escrita, voz pendiente", texto(false)],
    "revision-escrita": ["Revisión escrita", revision(true)],
    "reintento-escrito": ["Reintento escrito", texto(false, { i: 1, guia: "Añade esta vez qué consiguió el equipo.", lista: [...D.frases, D.fraseExtra], ir: "pregunta-escrita" })],
    "pregunta-escrita": ["Pregunta nueva escrita", texto(false, { i: 2, q: D.nueva.en, guia: D.nueva.es, lista: D.nueva.frases, ir: "resultado-escrito", ciega: true })],
    resultado: ["Resultado oral", resultado(false)],
    "resultado-escrito": ["Resultado escrito", resultado(true)],

    progreso: ["Repasos y progreso", page("r", `<div class="stack-l"><h1>${hoy.length ? `Tienes ${hoy.length === 1 ? "un repaso" : `${hoy.length} repasos`} para hoy` : D.repasos.length ? "Hoy no tienes repasos" : "Aquí verás tus repasos"}</h1>
      ${D.repasos.length ? `<section class="stack-l">${hoy.length ? `<ul class="list">${hoy.map(repaso).join("")}</ul>` : ""}${luego.length ? `<div class="stack"><h2>Próximos</h2><ul class="list">${luego.map(repaso).join("")}</ul></div>` : ""}</section>` : '<section class="stack"><p class="lead">Termina una práctica y te diremos qué día conviene volver.</p><div class="row cta"><a class="btn" href="#objetivo">Empezar a practicar</a></div></section>'}
      <section class="stack"><div class="stack-s"><h2>Cuánta ayuda necesitaste</h2><p class="muted">Explicar un proyecto, últimos 5 días de práctica. Lo oral y lo escrito se cuentan por separado.</p></div>
        <div class="cols2">${ayuda("Práctica oral", D.oral, "")}${ayuda("Práctica escrita", D.escrita, " w")}</div></section>
      ${D.repasos.length ? '<div class="row"><button class="btn quiet sm" type="button">Borrar mis datos de este navegador</button></div>' : ""}</div>`)],

    agente: ["Agente: preparar conversación", page("p", `<div class="stack-l"><div class="stack-s"><h1>Conversa con tu agente y repasa aquí lo que falló</h1><p class="lead">Es opcional. Usa el modo de voz del agente que ya tienes.</p></div>
      <div class="cols-src"><ol class="stack-l">
        <li class="stack-s"><h2>1. Elige tu agente</h2><div class="chips" role="group" aria-label="Tu agente">${["ChatGPT", "Claude", "Gemini", "Grok"].map((a, i) => `<button type="button" data-chip aria-pressed="${!i}">${a}</button>`).join("")}</div></li>
        <li class="stack-s"><h2>2. Copia el mensaje y pégalo allí</h2><p class="muted">Lleva la vacante y tus hechos confirmados. Quitamos tu nombre y tus datos de contacto.</p><div class="row cta"><button class="btn" type="button" data-copiar>Copiar mensaje</button><button class="btn sec" type="button"><span>Abrir <span data-agente>ChatGPT</span></span></button></div></li>
        <li class="stack-s"><h2>3. Conversa por voz</h2><p class="muted">Di «terminamos» cuando quieras parar. Tu agente escribirá el resumen.</p></li>
        <li class="stack-s"><h2>4. Trae el resumen</h2><div class="row cta"><a class="btn sec" href="#agente-resumen">Pegar resumen</a><a class="link" href="#agente-revisar">Ver con un ejemplo</a></div></li></ol>
      <section class="stack"><div class="row between"><h2>Esto es lo que vas a compartir</h2><button class="btn sec sm" type="button">Editar</button></div><div class="paper pre" id="mensaje">${esc(mensaje)}</div></section></div></div>`)],

    "agente-resumen": ["Agente: pegar resumen", page("p", `<div class="stack-l narrow"><div class="stack-s"><h1>Pega el resumen de tu agente</h1><p class="lead">Después eliges qué fallos quieres practicar.</p></div>
      <label class="field" for="resumen">Resumen<textarea class="input" id="resumen" rows="16">${esc(resumen)}</textarea></label>
      <div class="row cta"><a class="btn" href="#agente-revisar">Leer resumen</a><a class="link" href="#agente-error">Mi agente escribió otra cosa</a></div></div>`)],

    "agente-error": ["Aviso: resumen sin formato", page("p", `<div class="stack-l narrow"><h1>Pega el resumen de tu agente</h1>
      <div class="msg error" role="alert">${I.warn(undefined, 24)}<div class="stack-s"><h3>No encontramos fallos en este texto</h3><p>Falta la línea «DIJE» o «MEJOR». Copia esta petición, envíala a tu agente y pega aquí su respuesta.</p></div></div>
      <div class="paper">Escribe el resumen otra vez. Usa una línea para cada dato: DIJE, MEJOR, POR QUÉ y TIPO. Empieza con SOLUTIONS-CARDS 1.</div>
      <div class="row cta"><button class="btn" type="button" data-copiar>Copiar petición</button></div>
      <label class="field" for="resumen-mal">Resumen<textarea class="input" id="resumen-mal" rows="5" lang="en">Great job today! You were clear and confident. Keep practicing your past tense.</textarea></label>
      <div class="row cta"><a class="btn sec" href="#agente-revisar">Leer resumen</a></div></div>`)],

    "agente-revisar": ["Agente: elegir qué practicar", page("p", `<div class="stack-l"><div class="stack-s"><h1>Elige qué quieres practicar</h1><p class="lead">Tu agente encontró ${n(D.agente.fallos.length, "fallo", "fallos")}. Quita los que no reconozcas.</p></div>
      <div class="cols-main"><section class="stack" style="gap:24px"><ul class="facts panel">${D.agente.fallos.map(fallo).join("")}</ul><div class="row cta"><a class="btn" href="#agente-practica" data-cuenta${elegidos ? "" : ' aria-disabled="true"'}>${elegidos ? `Practicar ${n(elegidos, "fallo", "fallos")}` : "Elige al menos uno"}</a><a class="btn sec" href="#progreso">Guardar para mañana</a></div></section>
      <aside class="aside">${D.agente.falto.length ? `<h3>Lo que no contaste</h3><ul>${D.agente.falto.map((f) => `<li>${esc(f)}</li>`).join("")}</ul><a class="link small" href="#reintento">Practicarlo en tu proyecto</a>` : ""}<h3>De dónde sale esto</h3><p class="small muted">Lo escribió tu agente y puede equivocarse. Lo que dice de tu pronunciación es una opinión. No cuenta como práctica oral medida.</p></aside></div></div>`)],

    "agente-practica": ["Agente: practicar un fallo", page("p", `<div class="stack-l"><div class="cols-main"><section class="stack" style="gap:28px" data-practica data-max="1">
      <div class="stack-s"><p class="small muted">Fallo 1 de ${Math.max(1, elegidos)}, de tu conversación con ChatGPT</p><h1>${esc(D.agente.tarea)}</h1><p class="muted">Entonces dijiste: <span class="en said" lang="en">${esc(D.agente.fallos[0][0])}</span></p></div>
      ${seg(1)}<div class="panel stack" style="gap:24px">${frases([D.agente.frase], "keys")}${vista(1)}${grabar(6, 30, "progreso")}</div></section>
      <aside class="aside"><h3>Recuerda</h3><p class="small">${esc(D.agente.fallos[0][2])}</p><h3>Después</h3><p class="small muted">Te haremos una pregunta nueva que necesite esta misma frase.</p></aside></div></div>`)],

    cuenta: ["Cuenta opcional", page("c", `<div class="cols2" style="gap:64px"><section class="stack" style="gap:24px"><div class="stack-s"><h1>Guarda tu historial</h1><p class="lead">Crea una cuenta para seguir tus repasos en otro dispositivo.</p></div>
      <label class="field" for="mail">Correo<input class="input" id="mail" type="email" autocomplete="email" placeholder="nombre@ejemplo.com"></label><label class="field" for="pass">Contraseña<input class="input" id="pass" type="password" autocomplete="new-password" aria-describedby="pass-ayuda"><span class="small muted" id="pass-ayuda">Mínimo 8 caracteres</span></label>
      <div class="row cta"><a class="btn" href="#progreso">Crear cuenta</a><a class="btn sec" href="#resultado">Seguir sin cuenta</a></div><p class="small">¿Ya tienes cuenta? <a class="tap" href="#cuenta">Entrar</a></p></section>
      <section class="stack" style="gap:24px;padding-top:8px"><div class="stack-s"><h2>Se guarda en tu cuenta</h2><ul class="ideas">${["Los hechos que confirmaste", "Tus respuestas en texto y la ayuda que usaste", "Las fechas de tus repasos"].map((t) => `<li>${I.check("#166534")}<span>${t}</span></li>`).join("")}</ul></div>
        <div class="stack-s"><h2>No se guarda</h2><ul class="ideas">${["El PDF de tu CV", "El audio de tus respuestas"].map((t) => `<li>${I.miss("#64748b")}<span>${t}</span></li>`).join("")}</ul></div></section></div>`)],
  };
}

const head = (t) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t}</title>${FONTS}<style>${css}</style></head><body>`;
const sets = Object.fromEntries(Object.entries(variantes).map(([k, d]) => [k, pantallas(d)]));

rmSync(join(here, "pantallas"), { recursive: true, force: true });
for (const [k, set] of Object.entries(sets)) {
  const dir = join(here, "pantallas", ...(k === "demo" ? [] : [k]));
  mkdirSync(dir, { recursive: true });
  Object.entries(set).forEach(([id, [name, html]], i) => writeFileSync(join(dir, `${String(i + 1).padStart(2, "0")}-${id}.html`), `${head(name)}<div class="screen">${html}</div></body></html>`));
}
const tpl = Object.entries(sets).map(([k, set]) => Object.entries(set).map(([id, [name, html]]) => `<template data-set="${k}" data-id="${id}" data-name="${name}">${html}</template>`).join("\n")).join("\n");
writeFileSync(join(here, "prototipo.html"), `${head("Prototipo Solutions-cards")}<div class="screen" id="app"></div>
<div class="revisor" role="group" aria-label="Datos de prueba"><button type="button" data-datos="demo">Demo</button><button type="button" data-datos="peor">Peor caso</button><button type="button" data-datos="vacio">Vacío</button></div>
${tpl}<script>${js}</script></body></html>`);

const ids = new Set(Object.keys(sets.demo));
const rotos = [...new Set([...tpl.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).filter((x) => !ids.has(x)))];
console.log(`${ids.size} pantallas x ${Object.keys(sets).length} variantes; enlaces rotos: ${rotos.join(", ") || "ninguno"}; "undefined": ${/undefined|NaN/.test(tpl)}`);
