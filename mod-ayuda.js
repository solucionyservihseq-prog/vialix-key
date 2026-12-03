/* ============================================================
   VIALIX KEY v1.13.0 - Botón flotante de ayuda por WhatsApp
   ------------------------------------------------------------
   Abre un chat de WhatsApp con el soporte (VIALIX_CONFIG.SOPORTE_WHATSAPP).
   Se oculta mientras el conductor presenta pruebas o graba un recorrido,
   para que no lo toque por accidente ni lo use para consultar.
   ============================================================ */

const Ayuda = (() => {
  const OCULTAR_EN = ["view-teorica-pregunta", "view-hs-calibrar", "view-hs-medir", "view-telb-calibrar", "view-telb-medir", "view-pt-instr"];
  const CLAVE_BURBUJA = "vialix_ayuda_burbuja_vista";

  function alCambiarVista(id) {
    const caja = document.getElementById("ayuda-wsp");
    if (caja) caja.classList.toggle("hidden", OCULTAR_EN.includes(id));
  }

  document.addEventListener("DOMContentLoaded", () => {
    const num = VIALIX_CONFIG.SOPORTE_WHATSAPP;
    if (!num) { $("#ayuda-wsp").classList.add("hidden"); return; }
    $("#btn-ayuda-wsp").href = `https://wa.me/${num}?text=${encodeURIComponent(VIALIX_CONFIG.SOPORTE_MENSAJE || "")}`;
    // Burbuja de bienvenida: solo la primera vez en este celular
    let vista = false;
    try { vista = localStorage.getItem(CLAVE_BURBUJA) === "1"; } catch (e) { /* sin almacenamiento */ }
    if (!vista) {
      $("#ayuda-burbuja").classList.remove("hidden");
      setTimeout(() => $("#ayuda-burbuja").classList.add("hidden"), 8000);   // se recoge sola
    }
    const cerrar = () => {
      $("#ayuda-burbuja").classList.add("hidden");
      try { localStorage.setItem(CLAVE_BURBUJA, "1"); } catch (e) { /* sin almacenamiento */ }
    };
    $("#btn-ayuda-cerrar").addEventListener("click", cerrar);
    $("#btn-ayuda-wsp").addEventListener("click", cerrar);
    // Valores configurables que se muestran en pantalla
    $all(".tel-min-minutos").forEach((el) => { el.textContent = TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN; });
    // Evaluación de conocimiento: el compromiso habilita "Comenzar"
    $("#chk-teo-compromiso").addEventListener("change", (e) => { $("#btn-teo-comenzar").disabled = !e.target.checked; });
    const activa = document.querySelector(".view.active");
    if (activa) alCambiarVista(activa.id);
  });

  return { alCambiarVista };
})();
