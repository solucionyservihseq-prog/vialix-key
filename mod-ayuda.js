/* ============================================================
   VIALIX KEY v1.13.0 - Ayuda por WhatsApp y barra fija
   ------------------------------------------------------------
   Abre un chat de WhatsApp con el soporte (VIALIX_CONFIG.SOPORTE_WHATSAPP).
   v1.18.0: vive en la barra fija (Inicio · Emergencias · Ayuda).
   La barra se oculta mientras el conductor presenta pruebas o graba un recorrido,
   para que no lo toque por accidente ni lo use para consultar.
   ============================================================ */

const Ayuda = (() => {
  const OCULTAR_EN = ["view-teorica-pregunta", "view-hs-calibrar", "view-hs-medir", "view-telb-calibrar", "view-telb-medir", "view-pt-instr", "view-enviando", "view-hs-enviando"];

  function alCambiarVista(id) {
    const ocultar = OCULTAR_EN.includes(id);
    ["barra", "btn-emergencias-viales"].forEach((el) => document.getElementById(el).classList.toggle("hidden", ocultar));
    document.body.classList.toggle("sin-barra", ocultar);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const num = VIALIX_CONFIG.SOPORTE_WHATSAPP;
    if (num) $("#btn-ayuda-wsp").href = `https://wa.me/${num}?text=${encodeURIComponent(VIALIX_CONFIG.SOPORTE_MENSAJE || "")}`;
    else $("#btn-ayuda-wsp").classList.add("hidden");
    // Valores configurables que se muestran en pantalla
    $all(".tel-min-minutos").forEach((el) => { el.textContent = TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN; });
    // Evaluación de conocimiento: el compromiso habilita "Comenzar"
    $("#chk-teo-compromiso").addEventListener("change", (e) => { $("#btn-teo-comenzar").disabled = !e.target.checked; });
    const activa = document.querySelector(".view.active");
    if (activa) alCambiarVista(activa.id);
  });

  return { alCambiarVista };
})();
