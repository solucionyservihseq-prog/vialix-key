/* ============================================================
   VIALIX KEY v1.13.0 - Reporte individual (PDF)
   ------------------------------------------------------------
   "Reporte individual de la Prueba preventiva de seguridad vial":
   resultado de cada parte, intentos, refuerzos y recomendaciones,
   para guardarlo como evidencia en el sistema de gestión (PESV/SST).
   Es ORIENTATIVO: lleva el aviso de que no certifica la idoneidad
   para conducir (textos aprobados por el cliente).
   Se arma con lo guardado en este celular.
   ============================================================ */

const Reporte = (() => {
  const T = () => TAMIZAJE_CONFIG;
  const DIA = 24 * 60 * 60 * 1000;
  const VERDE = [0, 132, 61], GRIS = [95, 107, 102], TEXTO = [33, 37, 41], ROJO = [196, 52, 52], AMBAR = [176, 112, 0];

  function datos() {
    const id = state.identificacion;
    const todos = PruebasComun.todos(id);
    const limite = new Date(Date.now() - T().VIGENCIA_DIAS * DIA).toISOString();
    const vigentes = todos.filter((r) => r.fecha >= limite);
    const ultimos = {};
    vigentes.forEach((r) => { ultimos[r.prueba] = r; });
    const intentos = (p) => vigentes.filter((r) => r.prueba === p).length;
    const completas = T().PARTES.filter((p) => ultimos[p]);
    return { id, ultimos, intentos, completas, refuerzos: vigentes.filter((r) => r.prueba === "refuerzo"), completo: completas.length === T().PARTES.length };
  }

  const disponible = () => !!state.identificacion && datos().completo;

  const fecha = (iso) => iso ? new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" }) : "--";
  const dur = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`; };

  function fila(p, r) {
    if (!r) return { resultado: "Pendiente", color: GRIS, indicador: "--" };
    const s = r.resumen || {};
    const ok = !!s.dentro_referencia;
    let resultado = ok ? "Dentro de referencia" : "Por reforzar";
    let indicador = "";
    if (p === "teorica") { resultado = ok ? "Aprobada" : "No aprobada"; indicador = `${s.puntaje_pct}% (${s.correctas} de ${s.preguntas} correctas)`; }
    if (p === "reaccion") indicador = `Tiempo medio ${s.tiempo_medio_ms ?? "--"} ms · ${s.errores_totales ?? 0} errores`;
    if (p === "bimanual") indicador = `${s.pct_dentro_total ?? "--"}% dentro del camino · ${s.salidas_totales ?? 0} salidas`;
    if (p === "anticipacion") indicador = s.error_medio_abs_pct != null
      ? `Error medio ${s.error_medio_abs_pct}% del tiempo oculto · ${s.tendencia || ""}`
      : `Error medio ${s.error_medio_abs_ms ?? "--"} ms · ${s.tendencia || ""}`;
    if (p === "practica") {
      const veh = TELEMETRIA_CONFIG.VEHICULOS.find((v) => v.id === s.tipo_vehiculo);
      resultado = ok ? "Sin riesgo alto" : "Riesgo alto";
      indicador = `${veh ? veh.nombre : "Vehículo"} · ${dur(s.duracion_seg)} · riesgo ${s.nivel_riesgo || "--"} · ${s.indicador || ""}`;
    }
    return { resultado, color: ok ? VERDE : ROJO, indicador };
  }

  async function generar() {
    const d = datos();
    const doc = PdfMini.crear();
    const M = 40, W = doc.ANCHO - 2 * M, LIM = doc.ALTO - 52;
    let y = 34;
    const codigos = T().PARTES.map((p) => d.ultimos[p] && d.ultimos[p].id).filter(Boolean);
    const pie = (n) => {
      doc.linea(M, doc.ALTO - 40, M + W, doc.ALTO - 40, { color: [210, 216, 213] });
      doc.texto(M, doc.ALTO - 34, `VIALIX KEY · Reporte generado el ${new Date().toLocaleString("es-CO")} · Códigos de registro: ${codigos.join(" ")}`, { tam: 6.5, color: GRIS });
      doc.texto(M + W, doc.ALTO - 34, `Página ${n}`, { tam: 7, color: GRIS, alin: "der" });
    };
    let pagina = 1;
    const asegurar = (alto) => {
      if (y + alto <= LIM) return;
      pie(pagina++);
      doc.nuevaPagina();
      y = 40;
    };

    // Logos
    const [lv, la, lc] = await Promise.all([PdfMini.cargarJPEG("logo-vialix.png", 300), PdfMini.cargarJPEG("logo-arl-bolivar.png", 500), PdfMini.cargarJPEG("logo-eficacia-extras.png", 500)]);
    const logo = (im, x, alto, alinDer) => {
      if (!im) return 0;
      const w = (im.w / im.h) * alto;
      doc.imagen(im.bytes, im.w, im.h, alinDer ? x - w : x, y, w, alto);
      return w;
    };
    logo(lv, M, 36);
    const wc = logo(lc, M + W, 20, true);
    logo(la, M + W - wc - 12, 26, true);
    y += 46;

    doc.rect(M, y, W, 3, { relleno: VERDE });
    y += 12;
    y = doc.parrafo(M, y, W, "Reporte individual de la Prueba preventiva de seguridad vial", { tam: 15, negrita: true, color: VERDE });
    const empresa = LEGAL_CONFIG && LEGAL_CONFIG.RESPONSABLE_NOMBRE && !/POR COMPLETAR/.test(LEGAL_CONFIG.RESPONSABLE_NOMBRE)
      ? `${LEGAL_CONFIG.RESPONSABLE_NOMBRE} · NIT ${LEGAL_CONFIG.RESPONSABLE_NIT}` : "";
    if (empresa) { doc.texto(M, y + 2, `Empresa: ${empresa}`, { tam: 9.5, color: GRIS }); y += 16; }
    y += 6;

    // Datos del conductor
    const practica = d.ultimos.practica && d.ultimos.practica.resumen;
    const veh = practica ? (TELEMETRIA_CONFIG.VEHICULOS.find((v) => v.id === practica.tipo_vehiculo) || {}).nombre : "";
    doc.rect(M, y, W, 58, { relleno: [244, 247, 245] });
    const campo = (x, yy, etiqueta, valor) => {
      doc.texto(x, yy, etiqueta.toUpperCase(), { tam: 7, color: GRIS, negrita: true });
      doc.texto(x, yy + 10, valor || "--", { tam: 10.5, color: TEXTO, negrita: true });
    };
    campo(M + 12, y + 9, "Conductor", state.conductor);
    campo(M + W * 0.62, y + 9, "Identificación", state.identificacion);
    campo(M + 12, y + 33, "Placa", state.placa);
    campo(M + W * 0.32, y + 33, "Vehículo evaluado", veh);
    campo(M + W * 0.62, y + 33, "Partes completas", `${d.completas.length} de ${T().PARTES.length}`);
    y += 70;

    // Resultado global
    const fuera = T().PARTES.filter((p) => d.ultimos[p] && !d.ultimos[p].resumen.dentro_referencia);
    const global = !d.completo ? `Prueba incompleta: faltan ${T().PARTES.filter((p) => !d.ultimos[p]).map((p) => T().NOMBRES_PARTES[p]).join(", ")}.`
      : fuera.length ? `Prueba completa. Aspectos por reforzar: ${fuera.map((p) => T().NOMBRES_PARTES[p]).join(", ")}.`
      : "Prueba completa. Todas las partes quedaron dentro de la referencia.";
    const colG = !d.completo ? AMBAR : fuera.length ? AMBAR : VERDE;
    const altoG = doc.altoParrafo(W - 24, global, { tam: 10.5, negrita: true }) + 14;
    doc.rect(M, y, 4, altoG, { relleno: colG });
    doc.parrafo(M + 14, y + 7, W - 24, global, { tam: 10.5, negrita: true, color: colG });
    y += altoG + 14;

    // Tabla de resultados
    doc.texto(M, y, "Resultados por parte", { tam: 11.5, negrita: true, color: TEXTO });
    y += 18;
    const cols = [M, M + 150, M + 222, M + 272, M + W];
    const cab = ["Parte", "Fecha", "Intentos", "Resultado / indicador"];
    doc.rect(M, y, W, 18, { relleno: VERDE });
    cab.forEach((t, i) => doc.texto(cols[i] + 6, y + 5, t, { tam: 8.5, negrita: true, color: [255, 255, 255] }));
    y += 18;
    T().PARTES.forEach((p, i) => {
      const r = d.ultimos[p];
      const f = fila(p, r);
      const altoInd = doc.altoParrafo(cols[4] - cols[3] - 12, f.indicador, { tam: 8 });
      const alto = Math.max(30, altoInd + 22);
      asegurar(alto);
      if (i % 2) doc.rect(M, y, W, alto, { relleno: [248, 250, 249] });
      doc.parrafo(cols[0] + 6, y + 7, cols[1] - cols[0] - 10, T().NOMBRES_PARTES[p], { tam: 9, negrita: true, color: TEXTO });
      doc.texto(cols[1] + 6, y + 7, r ? fecha(r.fecha) : "--", { tam: 9, color: TEXTO });
      doc.texto(cols[2] + 6, y + 7, String(d.intentos(p) || "--"), { tam: 9, color: TEXTO });
      doc.texto(cols[3] + 6, y + 7, f.resultado, { tam: 9, negrita: true, color: f.color });
      doc.parrafo(cols[3] + 6, y + 19, cols[4] - cols[3] - 12, f.indicador, { tam: 8, color: GRIS });
      y += alto;
      doc.linea(M, y, M + W, y, { color: [225, 230, 227] });
    });
    y += 16;

    // Refuerzos
    if (d.refuerzos.length) {
      asegurar(40);
      doc.texto(M, y, "Refuerzos realizados", { tam: 11.5, negrita: true, color: TEXTO });
      y += 17;
      d.refuerzos.forEach((r) => {
        const t = `${fecha(r.fecha)} · ${r.resumen.parte_nombre || r.resumen.parte} · ${r.resumen.detalle || ""}`;
        asegurar(doc.altoParrafo(W - 12, t, { tam: 8.5 }) + 4);
        doc.texto(M, y, "•", { tam: 9, color: VERDE });
        y = doc.parrafo(M + 10, y, W - 12, t, { tam: 8.5, color: TEXTO }) + 3;
      });
      y += 10;
    }

    // Recomendaciones
    asegurar(40);
    doc.texto(M, y, "Recomendaciones para el conductor", { tam: 11.5, negrita: true, color: TEXTO });
    y += 17;
    T().PARTES.forEach((p) => {
      const r = d.ultimos[p];
      if (!r) return;
      // Psicomotrices dentro de la referencia: su recomendación es genérica, se omite para que quepa en una hoja
      if (["reaccion", "bimanual", "anticipacion"].includes(p) && r.resumen.dentro_referencia) return;
      const recs = String(r.resumen.recomendaciones || "").split(" | ").filter(Boolean);
      if (!recs.length) return;
      asegurar(30);
      doc.texto(M, y, T().NOMBRES_PARTES[p], { tam: 9, negrita: true, color: VERDE });
      y += 13;
      recs.slice(0, 2).forEach((t) => {
        asegurar(doc.altoParrafo(W - 12, t, { tam: 8.5 }) + 4);
        doc.texto(M, y, "•", { tam: 9, color: GRIS });
        y = doc.parrafo(M + 10, y, W - 12, t, { tam: 8.5, color: TEXTO }) + 3;
      });
      y += 5;
    });
    y += 6;

    // Aviso legal
    const aviso = "Herramienta de promoción y prevención de la seguridad vial. Los resultados son orientativos: no es un examen de aptitud psicofísica, no reemplaza la evaluación médica ocupacional ni el examen de un Centro de Reconocimiento de Conductores, y no certifica la idoneidad para conducir. Los datos se tratan según la Política de tratamiento de datos personales aceptada por el conductor (Ley 1581 de 2012).";
    const altoA = doc.altoParrafo(W - 20, aviso, { tam: 7.5 }) + 14;
    asegurar(altoA + 70);
    doc.rect(M, y, W, altoA, { relleno: [255, 248, 230] });
    doc.parrafo(M + 10, y + 7, W - 20, aviso, { tam: 7.5, color: [120, 84, 0] });
    y += altoA + 40;

    // Firmas
    const wF = (W - 40) / 2;
    doc.linea(M, y, M + wF, y, { color: TEXTO });
    doc.linea(M + wF + 40, y, M + W, y, { color: TEXTO });
    doc.texto(M, y + 5, "Firma del conductor", { tam: 8.5, color: GRIS });
    doc.texto(M + wF + 40, y + 5, "Revisó (SST / líder PESV) · nombre y fecha", { tam: 8.5, color: GRIS });
    pie(pagina);

    const hoy = new Date().toISOString().slice(0, 10);
    const nombre = `Reporte_Prueba_Preventiva_${String(state.identificacion || "").replace(/[^0-9A-Za-z]/g, "")}_${hoy}.pdf`;
    PdfMini.descargar(doc.blob(), nombre);
  }

  async function alPulsar() {
    const b = $("#btn-reporte-pdf");
    const texto = b.textContent;
    b.disabled = true;
    b.textContent = "Generando PDF…";
    try { await generar(); } catch (e) {
      console.warn("No se pudo generar el PDF:", e);
      alert("No se pudo generar el PDF en este celular. Inténtalo de nuevo o desde otro navegador.");
    } finally {
      b.textContent = texto;
      pintar();
    }
  }

  // Botón en la pantalla de la Prueba preventiva
  function pintar() {
    const b = $("#btn-reporte-pdf");
    if (!b) return;
    const ok = disponible();
    b.disabled = !ok;
    $("#reporte-ayuda").textContent = ok
      ? "Descárgalo y entrégalo a tu equipo de seguridad para el sistema de gestión (PESV)."
      : "Se habilita cuando termines las 3 partes de la prueba en este celular.";
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#btn-reporte-pdf").addEventListener("click", alPulsar);
  });

  return { disponible, generar, pintar, datos };
})();
