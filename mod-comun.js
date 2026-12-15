/* ============================================================
   VIALIX KEY v1.7.0 - Utilidades comunes de la prueba teórico-práctica
   ------------------------------------------------------------
   - Datos del conductor (los de VIALIX KEY: state.conductor, etc.).
   - Historial local de resultados (para mostrar el estado de cada parte).
   - Cola de envío al backend de PSICOTEST, con reintento sin conexión.
   - Bandera "prueba en curso" para que VIALIX KEY no se recargue sola
     en medio de una prueba cuando llega una versión nueva.
   ============================================================ */

// v1.13.0: confirma antes de detener un recorrido más corto que el mínimo
// v1.14.0: cuenta solo el tiempo medido, no el reloj desde que empezó
function confirmarDuracionMinima(muestras) {
  const min = (typeof TELEMETRIA_CONFIG !== "undefined" && TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN) || 0;
  if (!min || !muestras) return true;
  const llevas = Analisis.tiempoMedidoSeg(muestras) / 60;
  if (llevas >= min) return true;
  return window.confirm(`Llevas ${Math.floor(llevas)} min medidos y el mínimo es ${min} min. Un recorrido más corto NO se califica ni cuenta como intento.\n\n¿Detener de todas formas?`);
}

// v1.14.0: ¿el celular deja mantener la pantalla encendida? Si se bloquea, la práctica
// deja de medir. Se pide en el mismo toque del botón (algunos navegadores lo exigen) y
// se revisa antes de calibrar, para avisar cuando todavía se puede corregir.
const Pantalla = (() => {
  let pedido = null;
  const BATERIA_BAJA = 0.2;

  function pedir() {
    soltar();
    pedido = "wakeLock" in navigator
      ? navigator.wakeLock.request("screen").catch((e) => { console.warn("Pantalla encendida:", e); return null; })
      : Promise.resolve(undefined);
  }

  function soltar() {
    const p = pedido;
    pedido = null;
    if (p) p.then((l) => { if (l) return l.release(); }).catch(() => {});
  }

  // Devuelve "" si todo está bien, o el aviso para el conductor
  async function problema() {
    let lock = await (pedido || Promise.resolve(null));
    if (lock && lock.released) { pedir(); lock = await pedido; }   // el aviso de permisos pudo soltarla
    if (lock === undefined) return "Este navegador no puede mantener la pantalla encendida. Abre VIALIX KEY en <strong>Chrome actualizado</strong> (en iPhone, Safari).";
    if (lock === null) return "Tu celular no deja mantener la pantalla encendida y puede bloquearse solo. <strong>Quita el ahorro de batería</strong>.";
    try {
      const bat = navigator.getBattery ? await navigator.getBattery() : null;
      if (bat && !bat.charging && bat.level <= BATERIA_BAJA) return `Tienes la batería en <strong>${Math.round(bat.level * 100)}%</strong> y el celular puede bloquearse solo. <strong>Cárgalo y quita el ahorro de batería</strong>.`;
    } catch (e) { /* el navegador no informa la batería */ }
    return "";
  }

  // true = se puede seguir. La primera vez avisa y espera; si vuelve a tocar el botón, sigue
  async function lista(aviso) {
    const texto = await problema();
    const yaAvisado = !aviso.classList.contains("hidden");
    if (!texto || yaAvisado) { aviso.classList.add("hidden"); return true; }
    aviso.innerHTML = `🔒 ${texto} Con el celular bloqueado no se mide el recorrido.<br>Cuando lo corrijas, toca <strong>Continuar</strong>. Si no puedes, también puedes continuar: revisa que no se bloquee.`;
    aviso.classList.remove("hidden");
    soltar();
    return false;
  }

  return { pedir, soltar, lista };
})();

// v1.13.0: un recorrido más corto que el mínimo no alcanza para una calificación verídica
function recorridoSuficiente(duracionSeg) {
  const min = (typeof TELEMETRIA_CONFIG !== "undefined" && TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN) || 0;
  return !min || duracionSeg == null || duracionSeg >= min * 60;
}
function avisoRecorridoCorto(duracionSeg) {
  const min = TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN;
  const llevo = Math.round((duracionSeg || 0) / 6) / 10;
  return `⏱ Este recorrido midió ${String(llevo).replace(".", ",")} min. El mínimo es ${min} min, así que <strong>no se califica ni cuenta como intento</strong>. Haz un nuevo recorrido de al menos ${min} minutos con la app abierta.`;
}
function pintarAvisoRecorridoCorto(contenedor, sesion) {
  if (!contenedor || !sesion || sesion.modo_demo) return;
  const m = sesion.metricas || {};
  if (recorridoSuficiente(m.duracion_seg)) return;
  const aviso = document.createElement("div");
  aviso.className = "aviso-recorrido-corto";
  aviso.innerHTML = avisoRecorridoCorto(m.duracion_seg);
  contenedor.prepend(aviso);
}

// v1.13.0: botón que se activa solo si se mantiene presionado (celular en el bolsillo:
// evita detener la medición por un toque sin querer). Con teclado (Enter) actúa directo.
function botonMantener(boton, ms, alCompletar) {
  let inicio = null, cuadro = null;
  const pintar = (p) => boton.style.setProperty("--progreso", String(p));
  const cancelar = () => {
    inicio = null;
    cancelAnimationFrame(cuadro);
    pintar(0);
  };
  const paso = () => {
    if (inicio == null) return;
    const p = Math.min(1, (performance.now() - inicio) / ms);
    pintar(p);
    if (p >= 1) {
      cancelar();
      try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) { /* sin vibración */ }
      alCompletar();
    } else {
      cuadro = requestAnimationFrame(paso);
    }
  };
  boton.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button > 0) return;
    inicio = performance.now();
    cuadro = requestAnimationFrame(paso);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((t) => boton.addEventListener(t, cancelar));
  boton.addEventListener("contextmenu", (e) => e.preventDefault());
  boton.addEventListener("click", (e) => { if (e.detail === 0) alCompletar(); });   // teclado
}

const PruebasComun = (() => {
  const CLAVES = {
    COLA: "vialix_pruebas_cola",
    HISTORIAL: "vialix_pruebas_historial"
  };
  const MAX_HISTORIAL = 80;
  const sesionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) { return []; } };
  const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };

  function nuevoId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function esc(t) {
    return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function persona() {
    return { nombre: state.conductor || "", identificacion: state.identificacion || "", placa: state.placa || "" };
  }

  // Mientras haya una prueba o medición en curso, VIALIX KEY no se recarga sola
  function enCurso(valor) {
    window.VIALIX_PRUEBA_EN_CURSO = !!valor;
    if (!valor) Pantalla.soltar();
  }

  /* ---------- Resultados ---------- */

  function crearResultado(prueba, inicio, resumen, ensayos) {
    const p = persona();
    return {
      tipo: "resultado",
      id: nuevoId(),
      sesion_id: sesionId,
      fecha: inicio.toISOString(),
      fin: new Date().toISOString(),
      nombre: p.nombre,
      identificacion: p.identificacion,
      placa: p.placa,
      prueba,
      resumen,
      ensayos,
      dispositivo: `${navigator.userAgent.slice(0, 180)} | ${screen.width}x${screen.height}`
    };
  }

  function guardarHistorial(r) {
    const { ensayos, ...liviano } = r; // sin el detalle, para no llenar el almacenamiento
    const h = leer(CLAVES.HISTORIAL);
    h.push(liviano);
    escribir(CLAVES.HISTORIAL, h.slice(-MAX_HISTORIAL));
  }

  // Último resultado de cada prueba para una identificación (por defecto, el conductor actual)
  function ultimos(id = state.identificacion) {
    const res = {};
    leer(CLAVES.HISTORIAL)
      .filter((r) => r.identificacion === id)
      .forEach((r) => { if (!res[r.prueba] || r.fecha > res[r.prueba].fecha) res[r.prueba] = r; });
    return res;
  }

  // v1.13.0: todos los registros de una identificación, del más antiguo al más reciente
  function todos(id = state.identificacion) {
    return leer(CLAVES.HISTORIAL).filter((r) => r.identificacion === id).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  }

  /* ---------- Envío ---------- */

  function backendConfigurado() {
    const url = PSICOTEST_CONFIG.APPS_SCRIPT_URL;
    return !!url && !url.includes("PEGA_AQUI");
  }

  function pendiente(id) {
    return leer(CLAVES.COLA).some((r) => r.id === id);
  }

  function contarPendientes() {
    return leer(CLAVES.COLA).length;
  }

  let enviando = false;
  async function sincronizar() {
    if (enviando || !backendConfigurado() || !navigator.onLine) return;
    enviando = true;
    try {
      const enviados = new Set();
      for (const r of leer(CLAVES.COLA)) {
        try {
          const res = await fetch(PSICOTEST_CONFIG.APPS_SCRIPT_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" }, // evita preflight CORS
            body: JSON.stringify(r)
          });
          const data = await res.json();
          if (data && data.status === "ok") enviados.add(r.id);
          else if (data && data.codigo === "datos_invalidos") {
            enviados.add(r.id);   // reintentarlo no sirve: sale de la cola
            console.warn("El servidor rechazó el registro por datos inválidos (ref " + data.ref + ")");
          } else console.warn("El backend no recibió el registro, queda pendiente:", data && data.codigo);
        } catch (err) {
          console.warn("Sin conexión con el backend, queda pendiente:", err);
          break;
        }
      }
      // Releer por si llegó otro resultado mientras se enviaba
      escribir(CLAVES.COLA, leer(CLAVES.COLA).filter((r) => !enviados.has(r.id)));
    } finally {
      enviando = false;
    }
  }

  // Guarda en el celular, encola y trata de enviar de una vez
  async function registrar(r) {
    guardarHistorial(r);
    const cola = leer(CLAVES.COLA);
    cola.push(r);
    escribir(CLAVES.COLA, cola);
    await sincronizar();
  }

  // Encola cualquier registro para el backend de PSICOTEST (p. ej. autorizaciones)
  function encolar(registro) {
    const cola = leer(CLAVES.COLA);
    cola.push(registro);
    escribir(CLAVES.COLA, cola);
    sincronizar();
  }

  function textoEnvio(id) {
    if (!backendConfigurado()) return { texto: "Guardado solo en este celular (backend sin configurar).", ok: false };
    if (pendiente(id)) return { texto: "Guardado en el celular · se enviará al recuperar conexión.", ok: false };
    return { texto: "✓ Resultado guardado en Google Sheets.", ok: true };
  }

  function listaRecomendaciones(lista) {
    if (!lista || !lista.length) return "";
    return `<div class="recomendaciones"><h2>Recomendaciones</h2><ul>${lista.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`;
  }

  window.addEventListener("online", sincronizar);
  document.addEventListener("DOMContentLoaded", () => sincronizar());

  return { esc, nuevoId, persona, enCurso, crearResultado, registrar, encolar, ultimos, todos, textoEnvio, contarPendientes, sincronizar, listaRecomendaciones };
})();
