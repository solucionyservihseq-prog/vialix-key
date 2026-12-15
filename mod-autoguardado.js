/* ============================================================
   VIALIX KEY v1.14.0 - Autoguardado de la prueba práctica
   ------------------------------------------------------------
   Antes, el recorrido solo se guardaba al detener la medición: si el
   celular cerraba la app, se perdía y no quedaba rastro del intento.
   Ahora:
   1. Mientras se graba, las muestras nuevas se guardan cada 5 s.
   2. Al volver a abrir la app se revisa si quedó un recorrido cortado:
      - 10 minutos o más: se recupera y se califica como siempre.
      - Menos: no se califica, pero queda registrado el intento en la
        hoja de HEADSENSE, con el motivo, en la columna "Actividad".
   Los intentos cortados NO van a la pestaña "Practica" de PSICOTEST:
   el servidor daría la práctica por presentada y bloquearía al
   conductor durante un año.
   Usa una base propia en el celular: la de las sesiones no cambia, así
   que se puede volver a una versión anterior sin problema.
   El modo demostración no se guarda ni se registra.
   ============================================================ */

const Autoguardado = (() => {
  const DB = "vialix_key_encurso";
  const CLAVE_SALIDA = "vialix_encurso_salida";
  const CADA_MS = 5000;
  const PAUSA_MIN_MS = 3000;     // salidas más cortas no se anotan
  const hayLocks = () => !!(navigator.locks && navigator.locks.request);
  let dbPromesa = null;
  let act = null;                // medición en curso en esta página

  /* ---------- Almacenamiento ---------- */

  function abrirDb() {
    if (!dbPromesa) {
      dbPromesa = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB, 1);
          req.onupgradeneeded = () => {
            req.result.createObjectStore("cabeceras", { keyPath: "id" });
            req.result.createObjectStore("trozos", { keyPath: ["id", "n"] });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    }
    return dbPromesa;
  }

  async function operar(modo, fn) {
    const db = await abrirDb();
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["cabeceras", "trozos"], modo);
      const req = fn(tx.objectStore("cabeceras"), tx.objectStore("trozos"));
      tx.oncomplete = () => resolve(req ? req.result : null);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  const rango = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);
  const borrar = (id) => operar("readwrite", (cab, tro) => { cab.delete(id); tro.delete(rango(id)); });

  // localStorage se escribe al instante: alcanza a quedar aunque la página se esté cerrando
  const leerSalida = () => { try { return JSON.parse(localStorage.getItem(CLAVE_SALIDA)); } catch (e) { return null; } };
  const anotarSalida = (v) => {
    try { if (v) localStorage.setItem(CLAVE_SALIDA, JSON.stringify(v)); else localStorage.removeItem(CLAVE_SALIDA); } catch (e) { /* sin almacenamiento */ }
  };

  /* ---------- Durante la medición ---------- */

  // fase: "calibrando" o "midiendo". leerEstado: eventos y máximos del procesador, para las métricas
  function iniciar(sesion, fase, leerEstado) {
    if (act) terminar(act.sesion.id);
    if (!sesion || sesion.modo_demo) return;
    const propia = { sesion, fase, leerEstado, enviadas: 0, n: 0, pausas: 0, pausaMs: 0, ocultaDesde: null, soltar: null, reloj: null };
    act = propia;
    anotarSalida(null);
    // Mientras esta página exista, otra pestaña no puede tomar el recorrido por cortado
    if (hayLocks()) navigator.locks.request("vialix-encurso-" + sesion.id, () => new Promise((r) => { propia.soltar = r; if (propia.fin) r(); })).catch(() => {});
    guardar();
    setTimeout(() => { if (act === propia) guardar(); }, 1500);
    propia.reloj = setInterval(guardar, CADA_MS);
  }

  function guardar() {
    const a = act;
    if (!a) return Promise.resolve();
    const { muestras, ...datos } = a.sesion;
    const nuevas = (muestras || []).slice(a.enviadas);
    let estado = null;
    try { estado = a.leerEstado ? a.leerEstado() : null; } catch (e) { /* sin estado todavía */ }
    const n = a.n;
    a.enviadas += nuevas.length;
    if (nuevas.length) a.n++;
    return operar("readwrite", (cab, tro) => {
      cab.put({ id: a.sesion.id, fase: a.fase, datos, estado, pausas: a.pausas, pausaMs: a.pausaMs, guardado: Date.now() });
      if (nuevas.length) tro.put({ id: a.sesion.id, n, muestras: nuevas });
    }).catch((e) => console.warn("Autoguardado:", e));
  }

  // El conductor detuvo la medición: falta enviarla. Si la app se cierra aquí, se termina al volver a abrir
  function detenida(sesion, estado) {
    if (!act || act.sesion.id !== sesion.id) return;
    act.fase = "detenida";
    act.leerEstado = () => estado;
    clearInterval(act.reloj);
    anotarSalida(null);
    const nota = notaPausas(act.pausas, act.pausaMs);
    if (nota) sesion.etiqueta = `[${nota}] ${sesion.etiqueta}`;
    guardar();
  }

  async function terminar(id) {
    const a = act;
    if (a && a.sesion.id === id) {
      act = null;
      clearInterval(a.reloj);
      anotarSalida(null);
      a.fin = true;
      if (a.soltar) a.soltar();
    }
    try { await borrar(id); } catch (e) { console.warn("Autoguardado:", e); }
  }

  /* ---------- Salidas de la app mientras graba ---------- */

  const duracion = (ms) => ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${String(Math.round(ms / 6000) / 10).replace(".", ",")} min`;
  const notaPausas = (n, ms) => n ? `Salió de la app ${n} ${n === 1 ? "vez" : "veces"}, ${duracion(ms)}` : "";
  const grabando = () => act && act.fase !== "detenida";

  function alCambiarVisibilidad() {
    if (!grabando()) return;
    if (document.visibilityState === "hidden") {
      act.ocultaDesde = Date.now();
      // Al cerrar o recargar, el navegador avisa primero "pagehide" y después "hidden"
      if (!act.cerrando) anotarSalida({ id: act.sesion.id, tipo: "segundo_plano" });
      guardar();
      return;
    }
    act.cerrando = false;
    anotarSalida(null);
    const fuera = act.ocultaDesde ? Date.now() - act.ocultaDesde : 0;
    act.ocultaDesde = null;
    if (fuera < PAUSA_MIN_MS) return;
    act.pausas++;
    act.pausaMs += fuera;
    document.querySelectorAll(".auto-pausa").forEach((el) => {
      el.textContent = `⏸ La app estuvo ${duracion(fuera)} fuera de la pantalla y ese tiempo no cuenta. Déjala abierta, sin bloquear el celular.`;
      el.classList.remove("hidden");
    });
    guardar();
  }

  /* ---------- Al abrir la app: ¿quedó un recorrido cortado? ---------- */

  const MOTIVOS = {
    segundo_plano: "en segundo plano o con la pantalla bloqueada",
    cerrada: "cerró, recargó o devolvió la página",
    inesperado: "se cerró de golpe con la app en pantalla"
  };

  async function revisar(intento = 0) {
    let cabeceras = [];
    try { cabeceras = (await operar("readonly", (cab) => cab.getAll())) || []; } catch (e) { return; }
    const ocupadas = [];
    for (const c of cabeceras) {
      if (act && act.sesion.id === c.id) continue;
      if (!hayLocks()) {
        if (Date.now() - c.guardado < 3 * CADA_MS) ocupadas.push(c.id); else await recuperarSeguro(c);
        continue;
      }
      await navigator.locks.request("vialix-encurso-" + c.id, { ifAvailable: true }, async (lock) => {
        if (lock) await recuperarSeguro(c); else ocupadas.push(c.id);
      });
    }
    // Al recargar, la página anterior puede tardar un momento en soltar el recorrido
    if (ocupadas.length && intento < 4) setTimeout(() => revisar(intento + 1), 5000);
  }

  async function recuperarSeguro(c) {
    try { await recuperar(c); } catch (e) { console.warn("No se pudo recuperar el recorrido:", e); }
  }

  async function recuperar(c) {
    // Otra pestaña pudo haberlo recuperado mientras se esperaba el turno
    if (!(await operar("readonly", (cab) => cab.get(c.id)))) return;
    const trozos = (await operar("readonly", (cab, tro) => tro.getAll(rango(c.id)))) || [];
    const muestras = [].concat(...trozos.map((t) => t.muestras));
    const s = { ...c.datos, muestras, recuperada: true };
    const salida = leerSalida();
    const motivo = (salida && salida.id === c.id && salida.tipo) || "inesperado";
    const ultima = muestras.length ? muestras[muestras.length - 1][0] : 0;
    if (!s.fin) s.fin = new Date(Date.parse(s.inicio) + ultima).toISOString();
    if (s.perfil === "B") {
      s.metricas = Chasis.metricas(muestras, c.estado || { eventos: [] }, TELEMETRIA_CONFIG.PERFIL_B);
    } else {
      s.deriva = c.estado || null;
      s.metricas = Analisis.calcularMetricas(muestras, HEADSENSE_CONFIG) || { duracion_seg: 0, muestras: muestras.length, eventos: [] };
    }
    const seg = s.metricas.duracion_seg || 0;
    const completo = muestras.length > 1 && recorridoSuficiente(seg);
    if (c.fase !== "detenida") {
      s.interrumpida = !completo;
      const nota = notaPausas(c.pausas, c.pausaMs);
      const que = completo ? "Recuperado" : c.fase === "calibrando" ? "Intento cortado al calibrar" : `Intento cortado a los ${duracion(seg * 1000)}`;
      s.etiqueta = `[${que}: ${MOTIVOS[motivo]}${nota ? ". " + nota : ""}] ${s.etiqueta}`.slice(0, 120);
    }
    await Almacen.guardarSesion(s);
    if (completo) ModHeadsense.registrarPractica(s);   // va a la cola, con o sin conexión
    await borrar(c.id);
    if (salida && salida.id === c.id) anotarSalida(null);
    if (c.fase !== "detenida") avisar(completo, seg, c.fase, motivo);
    Almacen.enviarSesion(s);                           // si falla, se reintenta al recuperar conexión
  }

  function avisar(completo, seg, fase, motivo) {
    const min = TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN;
    const caja = document.createElement("div");
    caja.className = "auto-aviso";
    caja.setAttribute("role", "alert");
    caja.innerHTML = completo
      ? `<div class="auto-aviso-caja">
          <h2>✅ Recuperamos tu recorrido</h2>
          <p>La app se cerró, pero tus <strong>${duracion(seg * 1000)}</strong> de recorrido quedaron guardados y ya cuentan para tu prueba.</p>
          <button type="button" class="btn-primario">Entendido</button></div>`
      : `<div class="auto-aviso-caja">
          <h2>⏱ Tu recorrido se cortó</h2>
          <p>${fase === "calibrando" ? "Se cortó mientras se calibraba." : `Alcanzó a grabar <strong>${duracion(seg * 1000)}</strong>.`} Quedó registrado que lo intentaste.${motivo === "segundo_plano" ? " La app quedó en segundo plano o con la pantalla bloqueada, y así no puede medir." : ""}</p>
          <p>Para completarlo, haz uno nuevo de mínimo <strong>${min} minutos</strong>:</p>
          <ul><li>Deja VIALIX KEY abierta en pantalla, sin cambiar de app.</li>
          <li>Guarda el celular sin bloquearlo.</li>
          <li>Quita el ahorro de batería y cierra las demás apps.</li></ul>
          <p class="texto-ayuda">¿Se volvió a cerrar? Escríbenos con el botón Ayuda.</p>
          <button type="button" class="btn-primario">Entendido</button></div>`;
    const boton = caja.querySelector("button");
    boton.addEventListener("click", () => {
      caja.remove();
      if ($("#view-prueba").classList.contains("active")) irAPrueba();   // refresca el estado de la práctica
    });
    document.body.appendChild(caja);
  }

  document.addEventListener("visibilitychange", alCambiarVisibilidad);
  window.addEventListener("pagehide", () => {
    if (!grabando()) return;
    // Si ya llevaba rato en segundo plano, ese es el motivo: el celular la cerró después
    if (act.ocultaDesde && Date.now() - act.ocultaDesde > 1000) return;
    act.cerrando = true;
    anotarSalida({ id: act.sesion.id, tipo: "cerrada" });
  });
  document.addEventListener("DOMContentLoaded", () => revisar());

  return { iniciar, detenida, terminar };
})();
