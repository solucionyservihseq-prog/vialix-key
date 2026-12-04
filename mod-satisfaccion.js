/* ============================================================
   VIALIX KEY v1.13.0 - Calificación de la experiencia
   ------------------------------------------------------------
   Al terminar TODAS las partes de la Prueba preventiva aparece una
   sola vez por persona: 5 caritas (de "Muy mala" a "Excelente") y un
   comentario opcional. Va a la pestaña "Satisfaccion" de la hoja de
   PSICOTEST; el servidor tampoco acepta una segunda calificación de
   la misma identificación.
   "Ahora no" la vuelve a ofrecer la próxima vez (máximo 3 veces).
   ============================================================ */

const Satisfaccion = (() => {
  const CLAVE_POSPUESTA = "vialix_satisfaccion_pospuesta";   // { [identificacion]: veces }
  const MAX_POSPONER = 3;
  const ESCALA = [
    { valor: 1, texto: "Muy mala", color: "#E5484D", boca: "M14 31 Q24 23 34 31" },
    { valor: 2, texto: "Mala", color: "#F2994A", boca: "M15 30 Q24 26 33 30" },
    { valor: 3, texto: "Regular", color: "#E8B500", boca: "M15 29 L33 29" },
    { valor: 4, texto: "Buena", color: "#7CB342", boca: "M15 27 Q24 33 33 27" },
    { valor: 5, texto: "Excelente", color: "#00A651", boca: "M13 26 Q24 37 35 26" }
  ];
  let elegido = null;

  const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE_POSPUESTA) || "{}"); } catch (e) { return {}; } };
  const escribir = (v) => { try { localStorage.setItem(CLAVE_POSPUESTA, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };

  const cara = (e) => `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="${e.color}"/>
      <circle cx="17" cy="19" r="2.8" fill="#fff"/><circle cx="31" cy="19" r="2.8" fill="#fff"/>
      <path d="${e.boca}" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
    </svg>`;

  function yaCalifico(fechasServidor) {
    if (PruebasComun.todos().some((r) => r.prueba === "satisfaccion")) return true;
    return !!(fechasServidor && fechasServidor.satisfaccion);
  }

  // Se llama al mostrar la pantalla de la prueba
  function revisar(fechasServidor) {
    const id = state.identificacion;
    if (!id || !Reporte.disponible() || yaCalifico(fechasServidor)) return;
    if ((leer()[id] || 0) >= MAX_POSPONER) return;
    abrir();
  }

  function abrir() {
    elegido = null;
    $("#satisf-caras").innerHTML = ESCALA.map((e) => `
      <button type="button" class="satisf-cara" data-valor="${e.valor}" role="radio" aria-checked="false" aria-label="${e.texto}">
        ${cara(e)}<span>${e.texto}</span>
      </button>`).join("");
    $("#satisf-comentario").value = "";
    $("#btn-satisf-enviar").disabled = true;
    $("#satisf-gracias").classList.add("hidden");
    $("#satisf-formulario").classList.remove("hidden");
    $("#satisfaccion").classList.remove("hidden");
  }

  function cerrar() {
    $("#satisfaccion").classList.add("hidden");
  }

  function elegir(valor) {
    elegido = ESCALA.find((e) => e.valor === valor);
    document.querySelectorAll(".satisf-cara").forEach((b) => {
      const si = Number(b.dataset.valor) === valor;
      b.classList.toggle("activa", si);
      b.setAttribute("aria-checked", si ? "true" : "false");
    });
    $("#btn-satisf-enviar").disabled = false;
  }

  async function enviar() {
    if (!elegido) return;
    $("#btn-satisf-enviar").disabled = true;
    const resumen = {
      calificacion: elegido.valor,
      calificacion_texto: elegido.texto,
      comentario: $("#satisf-comentario").value.trim().slice(0, 500),
      version_app: "1.13.1",
      dentro_referencia: true,
      recomendaciones: ""
    };
    const r = PruebasComun.crearResultado("satisfaccion", new Date(), resumen, []);
    $("#satisf-formulario").classList.add("hidden");
    $("#satisf-gracias").classList.remove("hidden");
    PruebasComun.registrar(r);
    setTimeout(cerrar, 2500);
  }

  function posponer() {
    const id = state.identificacion;
    const v = leer();
    v[id] = (v[id] || 0) + 1;
    escribir(v);
    cerrar();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#satisf-caras").addEventListener("click", (e) => {
      const b = e.target.closest("[data-valor]");
      if (b) elegir(Number(b.dataset.valor));
    });
    $("#btn-satisf-enviar").addEventListener("click", enviar);
    $("#btn-satisf-luego").addEventListener("click", posponer);
  });

  return { revisar, abrir };
})();
