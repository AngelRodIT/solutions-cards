// Comportamiento del prototipo. La grabación es simulada: no usa el micrófono.
const app = document.getElementById("app");
const q = new URLSearchParams(location.search);
const alias = { worst: "peor", empty: "vacio" };
let datos = alias[q.get("data")] || q.get("data") || "demo";
const NOMBRES = ["frase completa", "palabras clave", "sin pistas"];
const MODOS = ["full", "keys", "none"];
let reloj;

function mostrar() {
  clearInterval(reloj);
  const id = location.hash.slice(1) || "inicio";
  const t = document.querySelector(`template[data-set="${datos}"][data-id="${CSS.escape(id)}"]`) || document.querySelector(`template[data-set="${datos}"]`);
  app.replaceChildren(t.content.cloneNode(true));
  document.title = `${t.dataset.name} | Solutions-cards`;
  app.querySelectorAll(".frases").forEach(ocultar);
  document.querySelectorAll("[data-datos]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.datos === datos));
  scrollTo(0, 0);
}

// Lo que no se ve tampoco se lee en voz alta.
function ocultar(f) {
  const m = f.dataset.mode;
  f.querySelectorAll(".w").forEach((w) => w.toggleAttribute("aria-hidden", false) || (m === "none" || (m === "keys" && !w.classList.contains("k")) ? w.setAttribute("aria-hidden", "true") : w.removeAttribute("aria-hidden")));
}

function grabar(rec) {
  clearInterval(reloj);
  const wave = rec.querySelector(".wave"), on = wave.querySelector(".on"), t = rec.querySelector("[data-t]"), max = +rec.dataset.max;
  on.getAnimations().forEach((a) => a.cancel());
  if (rec.dataset.estado === "grabando") {
    rec.dataset.estado = "";
    wave.style.setProperty("--fin", `${100 - (rec.seg / max) * 100}%`);
    rec.querySelector(".mic").setAttribute("aria-label", "Volver a grabar");
    return;
  }
  rec.dataset.estado = "grabando";
  rec.seg = 0;
  t.textContent = "0:00";
  rec.querySelector(".mic").setAttribute("aria-label", "Detener grabación");
  on.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: max * 1000, easing: "linear", fill: "forwards" });
  reloj = setInterval(() => {
    rec.seg += 1;
    t.textContent = `${Math.floor(rec.seg / 60)}:${String(rec.seg % 60).padStart(2, "0")}`;
    if (rec.seg >= max) grabar(rec);
  }, 1000);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button, a");
  if (!b) return;
  if (b.getAttribute("aria-disabled") === "true") return e.preventDefault();
  if (b.dataset.datos) {
    datos = b.dataset.datos;
    q.set("data", datos);
    history.replaceState(null, "", `?${q}${location.hash}`);
    return mostrar();
  }
  const seg = b.closest("[data-seg]");
  if (seg) {
    // Con teclado el cambio es inmediato.
    document.documentElement.toggleAttribute("data-sin-motion", e.detail === 0);
    const botones = [...seg.querySelectorAll("button")], i = botones.indexOf(b);
    botones.forEach((x) => x.setAttribute("aria-pressed", x === b));
    seg.style.setProperty("--i", i);
    const p = b.closest("[data-practica]");
    if (p && b.dataset.modo) {
      p.querySelectorAll(".frases").forEach((f) => { f.dataset.mode = MODOS[i]; ocultar(f); });
      p.dataset.max = Math.min(+p.dataset.max, i); // 0 es la mayor ayuda
      p.querySelector("[data-vista] b").textContent = NOMBRES[p.dataset.max];
    }
  }
  if (b.hasAttribute("data-chip")) {
    b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    app.querySelector("[data-agente]").textContent = b.textContent;
  }
  if (b.hasAttribute("data-copiar")) {
    const antes = b.textContent;
    navigator.clipboard?.writeText(app.querySelector(".paper").textContent).then(() => {
      b.textContent = "Copiado";
      setTimeout(() => { b.textContent = antes; }, 1600);
    }, () => getSelection().selectAllChildren(app.querySelector(".paper")));
  }
  if (b.classList.contains("mic")) grabar(b.closest("[data-rec]"));
});

document.addEventListener("change", (e) => {
  if (!e.target.matches("[data-fallo]")) return;
  const k = app.querySelectorAll("[data-fallo]:checked").length, c = app.querySelector("[data-cuenta]");
  c.textContent = k ? `Practicar ${k} ${k === 1 ? "fallo" : "fallos"}` : "Elige al menos uno";
  c.toggleAttribute("aria-disabled", false);
  if (!k) c.setAttribute("aria-disabled", "true");
});

addEventListener("hashchange", mostrar);
mostrar();
