/* ============================================================
   VIALIX KEY v1.8.0 - Prueba práctica híbrida
   ------------------------------------------------------------
   1. Menú de tarjetas: el conductor elige su tipo de vehículo.
   2. Según el perfil del vehículo (TELEMETRIA_CONFIG.VEHICULOS):
      - Perfil A (vehículo, pesado, maquinaria) → ModHeadsense:
        celular en la cabeza, posturas, espejos y cabeceos.
      - Perfil B (moto, no automotor) → este módulo: celular en el
        manubrio, dinámica del chasis con Chasis (tel-chasis.js).
   Las sesiones de los dos perfiles se guardan en el mismo almacén
   (Almacen) y van al backend de HEADSENSE.
   ============================================================ */

const ModTelemetria = (() => {
  const CLAVE_VEHICULO = "vialix_tel_vehiculo";
  const C = () => TELEMETRIA_CONFIG.PERFIL_B;
  // v1.13.0: en modo bolsillo los valores de BOLSILLO reemplazan a los del soporte
  const CB = () => ({ ...TELEMETRIA_CONFIG.PERFIL_B, ...TELEMETRIA_CONFIG.PERFIL_B.BOLSILLO });
  const CLAVE_MONTAJE = "vialix_tel_montaje";
  const montaje = () => (document.querySelector('input[name="telb-montaje"]:checked') || {}).value || "bolsillo";
  const b = {
    vehiculo: null,
    calib: null,
    procesador: null,
    sesion: null,
    t0: 0,
    reloj: null,
    wakeLock: null,
    sesionMostrada: null,
    geoWatch: null,
    gpsDemo: null
  };
  const esc = (t) => PruebasComun.esc(t);
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };

  /* ---------- 1. Menú de vehículos ---------- */

  function abrir() {
    if (typeof Refuerzo !== "undefined" && Refuerzo.bloqueado("practica")) return Refuerzo.abrir("practica");   // v1.13.0
    const ultimo = lsGet(CLAVE_VEHICULO);
    $("#tel-vehiculos").innerHTML = TELEMETRIA_CONFIG.VEHICULOS.map((v) => `
      <button type="button" class="tarjeta-vehiculo${v.id === ultimo ? " ultima" : ""}" data-vehiculo="${esc(v.id)}">
        <span class="tarjeta-icono">${v.icono}</span>
        <span class="tarjeta-texto">
          <strong>${esc(v.nombre)}</strong>
          <small>${esc(v.detalle)}</small>
        </span>
        <span class="tarjeta-perfil">${v.perfil === "A" ? "Cabeza" : "Bolsillo"}</span>
      </button>`).join("");
    showView("view-tel-vehiculo");
  }

  function elegir(id) {
    const v = TELEMETRIA_CONFIG.VEHICULOS.find((x) => x.id === id);
    if (!v) return;
    lsSet(CLAVE_VEHICULO, id);
    if (v.perfil === "A") ModHeadsense.abrir(v);
    else prepararB(v);
  }

  /* ---------- 2. Perfil B: preparar ---------- */

  function prepararB(v) {
    b.vehiculo = v;
    $("#telb-vehiculo").textContent = `${v.icono} ${v.nombre}`;
    const guardado = lsGet(CLAVE_MONTAJE);
    if (guardado) {
      const r = document.querySelector(`input[name="telb-montaje"][value="${guardado === "soporte" ? "soporte" : "bolsillo"}"]`);
      if (r) r.checked = true;
    }
    pintarInstrucciones();
    if (!$("#telb-placa").value) $("#telb-placa").value = v.id === "motocicleta" ? (state.placa || "") : "";
    $("#telb-campo-placa").classList.toggle("hidden", v.id !== "motocicleta");
    $("#telb-error").classList.add("hidden");
    $("#telb-bloqueo").classList.add("hidden");
    $("#btn-telb-activar").textContent = "Activar sensores y calibrar";
    showView("view-telb-preparar");
  }

  function pintarInstrucciones() {
    const v = b.vehiculo || {};
    const moto = v.id === "motocicleta";
    const asiento = moto ? "ya sentado en la moto" : "ya sobre la bicicleta o patineta";
    if (montaje() === "bolsillo") {
      $("#telb-instruccion-soporte").textContent = "Guarda el celular VERTICAL (de pie) en un bolsillo que cierre y lo sujete firme: ideal el bolsillo del pecho o el interno de la chaqueta. Que no quede suelto ni pueda caerse.";
      $("#telb-paso-2").textContent = "Activa la ubicación (GPS) del celular: la app la usa para medir frenadas, aceleraciones y curvas.";
      $("#telb-paso-3").innerHTML = `Calibra <strong>${asiento}</strong>, con el celular guardado en el bolsillo, quieto 3 segundos.`;
    } else {
      $("#telb-instruccion-soporte").textContent = moto
        ? "Fija el celular VERTICAL en el soporte del manubrio, con la pantalla hacia ti y la parte de arriba hacia arriba. Que el soporte esté firme y no vibre ni gire."
        : "Fija el celular VERTICAL en el soporte del manubrio de la bicicleta o patineta, con la pantalla hacia ti. Que no vibre ni gire.";
      $("#telb-paso-2").textContent = "No lo pongas acostado.";
      $("#telb-paso-3").innerHTML = "Al calibrar, deja el vehículo <strong>quieto y derecho</strong> 3 segundos (apoyado con los pies o en el gato central).";
    }
  }

  // Pide la ubicación antes de calibrar (en modo bolsillo es obligatoria)
  function permisoUbicacion() {
    return new Promise((resolve) => {
      if (!("geolocation" in navigator)) return resolve(false);
      navigator.geolocation.getCurrentPosition(() => resolve(true), (err) => resolve(err && err.code === 3), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  }

  async function activarB() {
    const boton = $("#btn-telb-activar");
    const error = $("#telb-error");
    const demo = $("#telb-demo").checked;
    const aviso = $("#telb-bloqueo");
    let textoBoton = "Activar sensores y calibrar";
    error.classList.add("hidden");
    if (!demo) Pantalla.pedir();   // v1.14.0
    boton.disabled = true;
    boton.textContent = "Activando sensores…";
    try {
      if (!demo) {
        if (!window.isSecureContext) throw new Error("Los sensores solo funcionan si la app se abre con https:// (desde GitHub Pages).");
        if (!(await Chasis.pedirPermiso())) throw new Error("No se dio permiso para usar los sensores de movimiento. Actívalo en los ajustes del navegador e inténtalo de nuevo.");
        if (montaje() === "bolsillo") {
          boton.textContent = "Activando ubicación…";
          if (!(await permisoUbicacion())) throw new Error("Activa la ubicación (GPS) y dale permiso a VIALIX KEY: con el celular en el bolsillo la app la necesita para medir frenadas y curvas.");
        }
      }
      if (!demo && !(await Pantalla.lista(aviso))) {
        textoBoton = "Continuar";
        return;
      }
      lsSet(CLAVE_MONTAJE, montaje());
      calibrarB(demo);
    } catch (err) {
      Pantalla.soltar();
      error.textContent = err.message;
      error.classList.remove("hidden");
    } finally {
      boton.disabled = false;
      boton.textContent = textoBoton;
    }
  }

  /* ---------- Calibración: vehículo quieto y derecho ---------- */

  async function calibrarB(demo) {
    showView("view-telb-calibrar");
    PruebasComun.enCurso(true);
    // v1.15.2: la pantalla también se mantiene encendida al calibrar. Si se apagaba
    // aquí (celular guardado antes de tiempo), la prueba no empezaba a medir.
    b.calibrando = true;
    pantallaEncendida();
    // v1.15.2: se anota cuánto tarda la calibración y si sale de la app mientras tanto
    b.cal = { inicio: Date.now(), pausas: 0, pausaMs: 0, ocultaDesde: document.visibilityState === "hidden" ? Date.now() : null };
    // v1.14.0: si la app se cierra al calibrar, también queda registrado el intento
    b.calib = null;
    Autoguardado.iniciar(crearSesion(demo), "calibrando");
    const texto = $("#telb-calibrar-texto");
    const progreso = $("#telb-calibrar-progreso");
    const duracion = C().DURACION_CALIBRACION_SEG * 1000;
    let lecturas = [];
    let inicio = null;
    const bolsillo = montaje() === "bolsillo";
    const quieto = bolsillo ? "Quédate quieto, con el celular en el bolsillo…" : "Deja el vehículo quieto y derecho, sin tocar el celular…";
    texto.textContent = quieto;
    progreso.style.width = "0%";

    const alLeer = (l) => {
      if (b.procesador) return medirLectura(l);
      // Calibrando: si se mueve, se vuelve a empezar
      const giro = Math.max(Math.abs(l.rot[0]), Math.abs(l.rot[1]), Math.abs(l.rot[2]));
      if (giro > 15) {
        lecturas = [];
        inicio = null;
        texto.textContent = "Se movió. " + quieto;
        return;
      }
      if (inicio == null) inicio = l.t;
      lecturas.push(l);
      const avance = Math.min(1, (l.t - inicio) / duracion);
      progreso.style.width = `${Math.round(avance * 100)}%`;
      if (avance >= 1) {
        try {
          b.calib = bolsillo ? Chasis.calibrarBolsillo(lecturas) : Chasis.calibrar(lecturas);
          lecturas = [];
          iniciarMedicionB(demo);
        } catch (err) {
          Chasis.detener();
          finCalibracionSinMedir();
          Autoguardado.terminar(b.idCalibrando);
          PruebasComun.enCurso(false);
          prepararB(b.vehiculo);
          $("#telb-error").textContent = err.message;
          $("#telb-error").classList.remove("hidden");
        }
      }
    };
    const ok = await Chasis.iniciar({ modoDemo: demo, alLeer });
    if (!ok) {
      finCalibracionSinMedir();
      Autoguardado.terminar(b.idCalibrando);
      PruebasComun.enCurso(false);
      prepararB(b.vehiculo);
      $("#telb-error").textContent = "Este celular no está enviando datos de movimiento. Usa un celular con acelerómetro y giroscopio, o marca “Modo demostración”.";
      $("#telb-error").classList.remove("hidden");
    }
  }

  // v1.15.2: nota para la hoja si la calibración tardó (celular en movimiento) o salió de la app
  const CAL_LENTA_MS = 20000;
  function textoTiempo(ms) {
    return ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${String(Math.round(ms / 6000) / 10).replace(".", ",")} min`;
  }
  function notaCalibracion() {
    const c = b.cal;
    b.cal = null;
    if (!c) return "";
    const ahora = Date.now();
    if (c.ocultaDesde != null) c.pausaMs += ahora - c.ocultaDesde;
    const total = ahora - c.inicio;
    if (total < CAL_LENTA_MS && !c.pausas) return "";
    let nota = `Calibró en ${textoTiempo(total)}`;
    if (c.pausas) nota += ` · salió de la app ${c.pausas} ${c.pausas === 1 ? "vez" : "veces"}, ${textoTiempo(c.pausaMs)}`;
    return nota;
  }

  // v1.15.2: si la calibración termina sin pasar a medir, se suelta la pantalla
  function finCalibracionSinMedir() {
    b.calibrando = false;
    b.cal = null;
    if (b.wakeLock) b.wakeLock.release().catch(() => {});
    b.wakeLock = null;
  }

  function cancelarCalibracion() {
    Chasis.detener();
    finCalibracionSinMedir();
    Autoguardado.terminar(b.idCalibrando);
    b.procesador = null;
    PruebasComun.enCurso(false);
    prepararB(b.vehiculo);
  }

  /* ---------- Medición ---------- */

  async function pantallaEncendida() {
    if (b.wakeLock && !b.wakeLock.released) return;   // v1.15.2: ya está pedida
    try { if ("wakeLock" in navigator) b.wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { /* sin bloqueo */ }
  }

  function crearSesion(demo) {
    const modo = b.calib ? b.calib.montaje : montaje();
    const sesion = {
      id: PruebasComun.nuevoId(),
      inicio: new Date().toISOString(),
      fin: null,
      usuario: state.conductor || "",
      identificacion: state.identificacion || "",
      // El montaje viaja en la etiqueta para no cambiar las columnas del backend de HEADSENSE
      etiqueta: `${modo === "bolsillo" ? "[Bolsillo] " : "[Soporte] "}${$("#telb-etiqueta").value.trim() || "Prueba preventiva"}`,
      placa: $("#telb-placa").value.trim().toUpperCase(),
      tipo_vehiculo: b.vehiculo.id,
      perfil: "B",
      modo_demo: demo,
      lat: "",
      lng: "",
      muestras: [],
      metricas: null,
      sincronizada: false
    };
    b.idCalibrando = sesion.id;
    return sesion;
  }

  function iniciarMedicionB(demo) {
    b.calibrando = false;
    // v1.15.2: vibra al empezar a medir, para saber que ya se puede guardar el celular
    try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) { /* sin vibración */ }
    b.sesion = crearSesion(demo);
    const notaCal = notaCalibracion();
    if (notaCal) b.sesion.etiqueta = `[${notaCal}] ${b.sesion.etiqueta}`;
    b.t0 = performance.now();
    const bolsillo = b.calib.montaje === "bolsillo";
    b.procesador = bolsillo
      ? Chasis.crearProcesadorBolsillo(CB(), b.calib, { alAlerta: mostrarAlerta })
      : Chasis.crearProcesador(C(), b.calib, { alAlerta: mostrarAlerta });
    if (bolsillo) seguirGps(demo);
    document.querySelectorAll(".auto-pausa").forEach((el) => el.classList.add("hidden"));
    Autoguardado.iniciar(b.sesion, "midiendo", () => b.procesador && b.procesador.estado());   // v1.14.0
    $("#telb-demo-aviso").classList.toggle("hidden", !demo);
    $("#telb-contadores").innerHTML = "";
    showView("view-telb-medir");
    pantallaEncendida();
    getGeo().then((geo) => {
      if (geo && b.sesion) { b.sesion.lat = geo.lat; b.sesion.lng = geo.lng; }
    });
    clearInterval(b.reloj);
    b.reloj = setInterval(actualizarPantalla, 1000);
  }

  // v1.13.0: GPS continuo para el modo bolsillo
  function seguirGps(demo) {
    pararGps();
    const enviar = (p) => { if (b.procesador && b.procesador.posicion) b.procesador.posicion({ ...p, t: performance.now() - b.t0 }); };
    if (demo) {
      const gen = Chasis.crearGpsDemo();
      const t0 = performance.now();
      b.gpsDemo = setInterval(() => enviar(gen((performance.now() - t0) / 1000 + 5)), 1000);
      return;
    }
    if (!("geolocation" in navigator)) return;
    b.geoWatch = navigator.geolocation.watchPosition((pos) => {
      const c = pos.coords;
      enviar({ v: c.speed, rumbo: c.heading, precision: c.accuracy, lat: c.latitude, lng: c.longitude });
    }, (err) => console.warn("GPS:", err && err.message), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }

  function pararGps() {
    if (b.geoWatch != null && "geolocation" in navigator) navigator.geolocation.clearWatch(b.geoWatch);
    b.geoWatch = null;
    clearInterval(b.gpsDemo);
    b.gpsDemo = null;
  }

  function medirLectura(l) {
    if (!b.sesion || document.visibilityState === "hidden") return;   // v1.14.0: fuera de la pantalla no cuenta
    // Tiempo relativo al inicio de la medición: así quedan los eventos y las muestras
    const rel = { ...l, t: l.t - b.t0 };
    b.procesador.procesar(rel);
    if (b.procesador.tocaMuestra(rel.t)) b.sesion.muestras.push(b.procesador.muestra(rel.t));
  }

  // Pantalla mínima: el conductor NO debe mirar el celular mientras conduce
  function actualizarPantalla() {
    if (!b.sesion) return;
    $("#telb-tiempo").textContent = Analisis.fmtDuracion(Math.floor(Analisis.tiempoMedidoSeg(b.sesion.muestras)));
    const ev = b.procesador.estado().eventos;
    const n = (tipo) => ev.filter((e) => e.tipo === tipo).length;
    $("#telb-contadores").innerHTML = [
      ["Frenadas", n("frenada_brusca")],
      ["Aceleraciones", n("aceleracion_brusca")],
      ["Inclinación", n("inclinacion_extrema")],
      ["Zigzag", n("zigzag")]
    ].map(([k, v]) => `<div><strong>${v}</strong><span>${k}</span></div>`).join("");
  }

  /* ---------- Alerta de caída o impacto ---------- */

  function mostrarAlerta(ev) {
    $("#telb-alerta-texto").textContent = ev.tipo === "caida"
      ? (ev.lado ? `Detectamos una posible caída (vehículo inclinado ${Math.round(ev.valor)}° hacia la ${ev.lado}).` : "Detectamos una posible caída.")
      : `Detectamos un golpe fuerte (${ev.valor} g).`;
    $("#telb-alerta").classList.remove("hidden");
    try { if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]); } catch (e) { /* sin vibración */ }
  }

  function cerrarAlerta() {
    $("#telb-alerta").classList.add("hidden");
  }

  function irAEmergencias() {
    cerrarAlerta();
    abrirEmergencias();   // pantalla EMERGENCIAS VIALES de VIALIX KEY (la medición sigue grabando)
  }

  async function detenerB() {
    if (!b.sesion) return;
    clearInterval(b.reloj);
    Chasis.detener();
    pararGps();
    if (b.wakeLock) b.wakeLock.release().catch(() => {});
    b.wakeLock = null;
    cerrarAlerta();
    const sesion = b.sesion;
    const estado = b.procesador.estado();
    b.sesion = null;
    b.procesador = null;
    sesion.fin = new Date().toISOString();
    PruebasComun.enCurso(false);

    if (sesion.muestras.length < 2) {
      Autoguardado.terminar(sesion.id);
      alert("La medición fue demasiado corta. No se guardó.");
      prepararB(b.vehiculo);
      return;
    }
    Autoguardado.detenida(sesion, estado);
    sesion.metricas = Chasis.metricas(sesion.muestras, estado, C());
    showView("view-hs-enviando");
    try { await Almacen.guardarSesion(sesion); } catch (err) { console.warn("No se pudo guardar en el celular:", err); }
    await Almacen.enviarSesion(sesion);
    ModHeadsense.registrarPractica(sesion);
    Autoguardado.terminar(sesion.id);
    mostrarResultado(sesion);
  }

  /* ---------- Resultado ---------- */

  function mostrarResultado(sesion) {
    b.sesionMostrada = sesion;
    Chasis.renderResultado($("#telb-resultado-contenido"), sesion);
    pintarAvisoRecorridoCorto($("#telb-resultado-contenido"), sesion);
    const estado = $("#telb-resultado-estado");
    if (sesion.sincronizada) {
      estado.textContent = "✓ Medición guardada en Google Sheets";
      estado.className = "estado-sync ok";
    } else if (!Almacen.backendConfigurado()) {
      estado.textContent = "Guardada solo en este celular (backend sin configurar)";
      estado.className = "estado-sync pendiente";
    } else {
      estado.textContent = "Guardada en el celular · se enviará al recuperar conexión";
      estado.className = "estado-sync pendiente";
    }
    showView("view-telb-resultado");
  }

  function descargarCSV() {
    const s = b.sesionMostrada;
    if (!s) return;
    Analisis.descargar(Analisis.nombreArchivo(s).replace(/^headsense_/, "chasis_"), Chasis.aCSV(s.muestras, HEADSENSE_CONFIG.CSV_FORMATO));
  }

  async function borrar() {
    const s = b.sesionMostrada;
    if (!s) return;
    const aviso = s.sincronizada
      ? "¿Borrar esta medición del celular? Seguirá guardada en Google Sheets."
      : "Esta medición NO se ha enviado a Google Sheets. Si la borras se pierde. ¿Borrarla del celular?";
    if (!confirm(aviso)) return;
    await Almacen.borrarSesion(s.id);
    b.sesionMostrada = null;
    ModHeadsense.historial();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#tel-vehiculos").addEventListener("click", (e) => {
      const t = e.target.closest("[data-vehiculo]");
      if (t) elegir(t.dataset.vehiculo);
    });
    $("#btn-tel-historial").addEventListener("click", () => ModHeadsense.historial());
    $("#btn-tel-volver").addEventListener("click", irAPrueba);
    $("#btn-telb-activar").addEventListener("click", activarB);
    $("#btn-telb-volver").addEventListener("click", abrir);
    $("#btn-telb-cancelar-calib").addEventListener("click", cancelarCalibracion);
    // v1.13.0: mantener presionado 3 s (el celular puede ir en el bolsillo con la pantalla encendida)
    botonMantener($("#btn-telb-detener"), 3000, () => { if (b.sesion && confirmarDuracionMinima(b.sesion.muestras)) detenerB(); });
    document.querySelectorAll('input[name="telb-montaje"]').forEach((r) => r.addEventListener("change", pintarInstrucciones));
    $("#btn-telb-alerta-ok").addEventListener("click", cerrarAlerta);
    $("#btn-telb-alerta-emergencia").addEventListener("click", irAEmergencias);
    $("#btn-telb-csv").addEventListener("click", descargarCSV);
    $("#btn-telb-borrar").addEventListener("click", borrar);
    $("#btn-telb-fin").addEventListener("click", irAPrueba);
    document.addEventListener("visibilitychange", () => {
      // v1.15.2: salidas de la app durante la calibración
      if (b.calibrando && b.cal) {
        if (document.visibilityState === "hidden") {
          if (b.cal.ocultaDesde == null) { b.cal.ocultaDesde = Date.now(); b.cal.pausas++; }
        } else if (b.cal.ocultaDesde != null) {
          b.cal.pausaMs += Date.now() - b.cal.ocultaDesde;
          b.cal.ocultaDesde = null;
        }
      }
      if (document.visibilityState === "visible" && (b.sesion || b.calibrando)) pantallaEncendida();
    });
  });

  return { abrir, mostrarResultado };
})();
