/* ============================================================
   VIALIX KEY - Lógica de la aplicación
   ============================================================ */

const STORAGE_KEYS = {
  CONDUCTOR: "vialix_conductor",
  IDENTIFICACION: "vialix_identificacion",
  PLACA: "vialix_placa",
  CORREO: "vialix_correo",
  CELULAR: "vialix_celular",
  QUEUE: "vialix_queue_pendiente"
};

const state = {
  conductor: null,
  identificacion: null,
  placa: null,
  correo: null,
  celular: null,
  ubicacion: "pendiente", // pendiente | ok | sin_senal | denegada | apagada | no_soportada
  ultimaGeo: null // ubicación más reciente, para registrar la alerta sin demorar la llamada
};

/* ---------- Utilidades ---------- */

function $(sel) { return document.querySelector(sel); }

// v1.11.0: escapa texto antes de insertarlo como HTML (defensa contra XSS)
function escHTML(t) {
  return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function $all(sel) { return Array.from(document.querySelectorAll(sel)); }

function showView(id) {
  $all(".view").forEach(v => v.classList.remove("active"));
  $(`#${id}`).classList.add("active");
  window.scrollTo(0, 0);
  if (typeof Ayuda !== "undefined") Ayuda.alCambiarVista(id);
  actualizarNotaInicio();
}

function nowISO() {
  return new Date().toISOString();
}

function getGeo() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);

    let resuelto = false;
    const finalizar = (valor) => {
      if (resuelto) return;
      resuelto = true;
      resolve(valor);
    };

    // Red de seguridad: si el navegador nunca llama a los callbacks
    // (p. ej. un prompt de permiso que se queda sin responder), no
    // dejamos el flujo colgado esperando la ubicación.
    setTimeout(() => finalizar(null), 4500);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => finalizar({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => finalizar(null),
        { timeout: 4000 }
      );
    } catch (e) {
      finalizar(null);
    }
  });
}

/* ---------- Envío de datos (con cola offline) ---------- */

// v1.11.0: identificador único por registro (el backend v2 lo usa para no duplicar filas)
function asegurarId(payload) {
  if (!payload.id) payload.id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return payload;
}

// v1.11.0: el backend rechazó el registro por inválido → reintentarlo no sirve
function rechazadoPorDatos(data) {
  return !!(data && data.status === "error" && data.codigo === "datos_invalidos");
}

function queuePending(payload) {
  asegurarId(payload);
  const queue = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || "[]");
  queue.push(payload);
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(queue));
}

async function sendToBackend(payload) {
  asegurarId(payload);
  if (!VIALIX_CONFIG.APPS_SCRIPT_URL || VIALIX_CONFIG.APPS_SCRIPT_URL.includes("PEGA_AQUI")) {
    console.warn("APPS_SCRIPT_URL no configurada. Guardando en cola local.");
    queuePending(payload);
    return { ok: false, offline: true };
  }
  try {
    const res = await fetch(VIALIX_CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // evita preflight CORS
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data && data.status === "ok") return { ok: true };
    if (rechazadoPorDatos(data)) {
      console.warn("El servidor rechazó el registro por datos inválidos (ref " + data.ref + ")");
      return { ok: false, rechazado: true };
    }
    throw new Error("Respuesta inválida del backend");
  } catch (err) {
    console.warn("No se pudo enviar, se guarda en cola local:", err);
    queuePending(payload);
    return { ok: false, offline: true };
  }
}

async function reintentarCola() {
  const queue = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || "[]");
  if (queue.length === 0 || !navigator.onLine) return;
  if (!VIALIX_CONFIG.APPS_SCRIPT_URL || VIALIX_CONFIG.APPS_SCRIPT_URL.includes("PEGA_AQUI")) return;

  const restante = [];
  for (const item of queue) {
    asegurarId(item);
    try {
      const res = await fetch(VIALIX_CONFIG.APPS_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(item)
      });
      const data = await res.json();
      if (rechazadoPorDatos(data)) console.warn("Registro descartado por datos inválidos (ref " + data.ref + ")");
      else if (!data || data.status !== "ok") restante.push(item);
    } catch (e) {
      restante.push(item);
    }
  }
  // Conservar lo que se haya encolado mientras se enviaba
  const actual = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || "[]");
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(restante.concat(actual.slice(queue.length))));
  actualizarBadgeCola();
}

function actualizarBadgeCola() {
  const queue = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || "[]");
  // v1.16.0: el aviso está en los dos menús (permanente y ocasional)
  $all("#cola-badge, #cola-badge-ocasional").forEach((badge) => {
    if (queue.length > 0) badge.textContent = queue.length;
    badge.classList.toggle("hidden", queue.length === 0);
  });
}

/* ---------- Emergencias (primera pantalla) ---------- */

// Actualiza en segundo plano la ubicación (así el toque en un botón de
// llamada no espera al GPS) y pide el permiso desde el primer momento.
async function refrescarUbicacion() {
  const geo = await getGeo();
  if (geo) state.ultimaGeo = geo;
}

// Cada toque en un botón de llamada deja registrado dónde y cuándo se pidió
// ayuda. Se guarda primero en la cola local y luego se sincroniza, para que
// no se pierda aunque el teléfono pase a la pantalla de llamada.
function registrarAlertaEmergencia(linea) {
  queuePending({
    tipo: "panico",
    timestamp: nowISO(),
    conductor: state.conductor || "SIN_IDENTIFICAR",
    identificacion: state.identificacion || "",
    placa: state.placa || "",
    linea: linea.nombre,
    lat: state.ultimaGeo ? state.ultimaGeo.lat : "",
    lng: state.ultimaGeo ? state.ultimaGeo.lng : ""
  });
  actualizarBadgeCola();
  reintentarCola();
}

// v1.18.0: iconos propios para las líneas de config.js; si se pone otro emoji, se muestra tal cual
const ICONOS_LINEA = { "🚑": "i-ambulancia", "🛡️": "i-escudo", "📞": "i-telefono", "💬": "i-whatsapp" };
function iconoLinea(icono) {
  const propio = ICONOS_LINEA[icono || "📞"];
  return propio ? `<svg class="icono" aria-hidden="true"><use href="#${propio}"></use></svg>` : escHTML(icono);
}

function renderLlamadas(idContenedor) {
  const cont = $(idContenedor);
  cont.innerHTML = "";
  VIALIX_CONFIG.LINEAS_EMERGENCIA.forEach((linea) => {
    const a = document.createElement("a");
    a.className = `llamada llamada-${linea.estilo || "gris"}`;
    a.href = linea.enlace;
    if (linea.externo) {
      a.target = "_blank";
      a.rel = "noopener";
    }
    a.addEventListener("click", () => registrarAlertaEmergencia(linea));
    a.innerHTML = `
      <span class="llamada-icono">${iconoLinea(linea.icono)}</span>
      <span class="llamada-texto">
        <strong>${escHTML(linea.nombre)}</strong>
        <small>${escHTML(linea.detalle || "")}</small>
      </span>
    `;
    cont.appendChild(a);
  });
}

function abrirEmergencias() {
  refrescarUbicacion();
  $("#guia-heridos").classList.add("hidden");
  $("#guia-sin-heridos").classList.add("hidden");
  ["#btn-hay-heridos", "#btn-no-heridos"].forEach((b) => { $(b).classList.remove("activo"); $(b).setAttribute("aria-pressed", "false"); });
  $("#modal-emergencia").classList.add("active");
  document.body.classList.add("emergencia-abierta");
  $("#btn-emergencias-viales").setAttribute("aria-expanded", "true");
  $(".emergencia-hoja").scrollTop = 0;
}

function cerrarEmergencias() {
  $("#modal-emergencia").classList.remove("active");
  document.body.classList.remove("emergencia-abierta");
  $("#btn-emergencias-viales").setAttribute("aria-expanded", "false");
}

function mostrarGuiaEmergencia(hayHeridos) {
  $("#guia-heridos").classList.toggle("hidden", !hayHeridos);
  $("#guia-sin-heridos").classList.toggle("hidden", hayHeridos);
  $("#btn-hay-heridos").classList.toggle("activo", hayHeridos);
  $("#btn-no-heridos").classList.toggle("activo", !hayHeridos);
  $("#btn-hay-heridos").setAttribute("aria-pressed", String(hayHeridos));
  $("#btn-no-heridos").setAttribute("aria-pressed", String(!hayHeridos));
}

/* ---------- Bienvenida: datos, ubicación y tipo de conductor ---------- */

// Pide el permiso de ubicación (el navegador muestra su propio aviso) y
// espera con calma a que la persona responda, a diferencia de getGeo().
// v1.9.1: la ubicación es obligatoria para continuar.
//   denegada  → la persona no dio el permiso (bloquea)
//   apagada   → el GPS / la ubicación del celular está apagada (bloquea)
//   sin_senal → hay permiso pero el GPS no respondió a tiempo (deja continuar:
//               no es culpa del conductor y la ubicación se reintenta después)
function solicitarUbicacion() {
  const intento = (opciones) => new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.ultimaGeo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        resolve("ok");
      },
      (err) => resolve(!err ? "sin_senal" : err.code === 1 ? "denegada" : err.code === 2 ? "apagada" : "sin_senal"),
      opciones
    );
  });
  if (!navigator.geolocation) return Promise.resolve("no_soportada");
  return intento({ timeout: 20000, enableHighAccuracy: true }).then((r) =>
    // Bajo techo el GPS de alta precisión puede tardar: segundo intento con la red
    r === "sin_senal" ? intento({ timeout: 15000, enableHighAccuracy: false, maximumAge: 600000 }) : r
  );
}

function ubicacionPermitida() {
  return state.ubicacion === "ok" || state.ubicacion === "sin_senal";
}

// Estado del permiso sin mostrar el aviso del navegador (si el navegador lo soporta)
async function permisoUbicacion() {
  try {
    if (navigator.permissions && navigator.permissions.query) {
      return (await navigator.permissions.query({ name: "geolocation" })).state; // granted | denied | prompt
    }
  } catch (e) { /* navegador sin Permissions API */ }
  return "desconocido";
}

function pasosActivarUbicacion() {
  const iphone = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  return iphone
    ? "En el iPhone: Ajustes → Privacidad y seguridad → Localización (activada) → Safari → \"Al usar la app\". Luego vuelve aquí y toca \"Reintentar\"."
    : "En Android: toca el candado 🔒 junto a la dirección (o en Chrome: ⋮ → Configuración → Configuración de sitios → Ubicación) y elige \"Permitir\". Revisa también que la Ubicación del celular esté encendida. Luego toca \"Reintentar\".";
}

function mostrarEstadoUbicacion() {
  const el = $("#estado-ubicacion");
  const mensajes = {
    ok: "✅ Ubicación activada. ¡Gracias!",
    sin_senal: "✅ Permiso de ubicación activado. La señal del GPS está débil en este momento; se volverá a intentar automáticamente.",
    denegada: "⛔ Para usar VIALIX KEY debes permitir la ubicación. " + pasosActivarUbicacion(),
    apagada: "⛔ La ubicación de tu celular está apagada. Enciéndela (desliza desde arriba y activa \"Ubicación\") y toca \"Reintentar\".",
    no_soportada: "⛔ Este navegador no permite obtener la ubicación. Abre VIALIX KEY en Chrome (Android) o Safari (iPhone)."
  };
  el.textContent = mensajes[state.ubicacion] || "";
  el.className = "estado-ubicacion " + (ubicacionPermitida() ? "estado-ok" : "estado-alerta estado-bloqueo");
  el.classList.toggle("hidden", !mensajes[state.ubicacion]);
  $("#btn-activar-ubicacion").classList.toggle("hidden", ubicacionPermitida());
  $("#btn-activar-ubicacion").textContent = state.ubicacion === "pendiente" ? "📍 Activar ubicación ahora" : "🔄 Ya la activé, reintentar";
}

async function activarUbicacion() {
  const btn = $("#btn-activar-ubicacion");
  btn.disabled = true;
  btn.textContent = "Esperando tu respuesta…";
  state.ubicacion = await solicitarUbicacion();
  btn.disabled = false;
  mostrarEstadoUbicacion();
}

function mostrarBloqueInicio(cual) {
  ["datos", "tipo"].forEach((b) => $("#bloque-" + b).classList.toggle("hidden", b !== cual));
  ["#inicio-resumen", "#inicio-indice"].forEach((s) => $(s).classList.toggle("hidden", cual !== "tipo"));   // v1.18.0
  actualizarNotaInicio();
}

// v1.18.0: "Inicio" de la barra. Desde cualquier pantalla lleva a la bienvenida;
// si ya está en la bienvenida, abre "Editar mis datos".
function enBienvenida() {
  return $("#view-inicio").classList.contains("active") && !$("#bloque-tipo").classList.contains("hidden");
}

function actualizarNotaInicio() {
  $("#barra-inicio-nota").classList.toggle("hidden", !enBienvenida());
}

function irAInicioBarra() {
  clearInterval(focoInterval);   // si estaba en la respiración, que no lo saque de aquí al terminar
  if (enBienvenida()) {
    precargarDatos();
    mostrarBloqueInicio("datos");
    window.scrollTo(0, 0);
  } else if (state.conductor && state.identificacion && state.placa && state.correo && state.celular && ModLegal.vigente() && ubicacionPermitida()) {
    volverABienvenida();
  } else {
    renderInicio();   // conductor nuevo o sin permiso de ubicación: completa sus datos
  }
}

function precargarDatos() {
  if (state.conductor) $("#input-conductor").value = state.conductor;
  if (state.identificacion) $("#input-identificacion").value = state.identificacion;
  if (state.placa) $("#input-placa").value = state.placa;
  if (state.correo) $("#input-correo").value = state.correo;
  if (state.celular) $("#input-celular").value = state.celular;
  ModLegal.precargarCasillas();   // v1.10.0: casillas según lo que autorizó esta identificación
}

function mostrarTipoConductor() {
  $("#inicio-nombre").textContent = state.conductor;
  $("#inicio-placa").textContent = state.placa;
  mostrarBloqueInicio("tipo");
  // v1.13.0: la Prueba preventiva está en la bienvenida
  Tamizaje.pintarInicio();
}

// v1.13.0: "Volver" desde la Prueba regresa a la bienvenida
function volverABienvenida() {
  showView("view-inicio");
  mostrarTipoConductor();
}

async function renderInicio() {
  // Quien ya se registró ve directamente las dos opciones (permanente / ocasional),
  // siempre que mantenga el permiso de ubicación (v1.9.1); quien es nuevo, tiene
  // datos incompletos o quitó el permiso completa primero sus datos.
  const completo = state.conductor && state.identificacion && state.placa && state.correo && state.celular;
  // La pantalla (con el botón de EMERGENCIAS VIALES) se muestra de inmediato,
  // sin esperar al GPS: mientras se revisa el permiso se ven los datos.
  precargarDatos();
  mostrarBloqueInicio("datos");
  showView("view-inicio");
  // v1.10.0: también debe haber aceptado la versión vigente de los Términos
  if (completo && ModLegal.vigente() && await ubicacionAutorizada()) {
    mostrarTipoConductor();
  } else if (completo) {
    mostrarEstadoUbicacion();   // explica por qué no pasa directo
  }
}

// ¿Se puede dejar pasar a quien ya tiene sus datos guardados?
async function ubicacionAutorizada() {
  if (ubicacionPermitida()) return true;
  const permiso = await permisoUbicacion();
  if (permiso === "granted") {
    state.ubicacion = "ok";
    refrescarUbicacion();               // en segundo plano
    return true;
  }
  if (permiso === "denied") {
    state.ubicacion = "denegada";
    return false;
  }
  // "prompt" (aún no decide) o navegador sin Permissions API: pedirla ahora
  state.ubicacion = await solicitarUbicacion();
  return ubicacionPermitida();
}

async function guardarDatos() {
  const nombre = $("#input-conductor").value.trim();
  const identificacion = $("#input-identificacion").value.trim();
  const placa = $("#input-placa").value.trim().toUpperCase();
  const correo = $("#input-correo").value.trim().toLowerCase();
  const celular = $("#input-celular").value.replace(/\D/g, "");
  if (!nombre || !identificacion || !placa || !correo || !celular) {
    alert("Por favor escribe tu nombre, identificación, placa, correo y celular para continuar.");
    return;
  }
  // v1.10.1: correo válido y celular colombiano (10 dígitos, empieza por 3)
  const errorDatos = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)
    ? "Revisa tu correo electrónico: debe tener la forma nombre@dominio.com."
    : !/^3\d{9}$/.test(celular)
      ? "Revisa tu celular: debe tener 10 dígitos y empezar por 3 (ej: 3001234567)."
      : "";
  $("#datos-error").textContent = errorDatos;
  $("#datos-error").classList.toggle("hidden", !errorDatos);
  if (errorDatos) {
    $("#datos-error").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  // v1.10.0: aceptar los Términos y la Política de datos es obligatorio
  if (!ModLegal.validarBienvenida()) return;
  state.conductor = nombre;
  state.identificacion = identificacion;
  state.placa = placa;
  state.correo = correo;
  state.celular = celular;
  localStorage.setItem(STORAGE_KEYS.CORREO, correo);
  localStorage.setItem(STORAGE_KEYS.CELULAR, celular);
  localStorage.setItem(STORAGE_KEYS.CONDUCTOR, nombre);
  localStorage.setItem(STORAGE_KEYS.IDENTIFICACION, identificacion);
  localStorage.setItem(STORAGE_KEYS.PLACA, placa);

  // v1.9.1: la ubicación es obligatoria. Se pide (o se vuelve a intentar) y,
  // si no hay permiso o el GPS está apagado, NO se deja continuar.
  if (!ubicacionPermitida()) {
    const btn = $("#btn-guardar-datos");
    btn.disabled = true;
    btn.textContent = "Solicitando ubicación…";
    state.ubicacion = await solicitarUbicacion();
    btn.disabled = false;
    btn.textContent = "Continuar";
    mostrarEstadoUbicacion();
    if (!ubicacionPermitida()) {
      $("#estado-ubicacion").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
  }
  ModLegal.guardarBienvenida();   // deja evidencia de la autorización (o de su cambio)
  mostrarTipoConductor();
}

function elegirTipo(tipo) {
  menuActual = tipo;
  volverAlMenu();
}

// v1.16.0: el chequeo se abre desde los dos menús, la novedad y el riesgo en ruta desde permanente, y el recorrido desde ocasional;
// al terminar o volver se regresa al menú por el que se entró.
let menuActual = "permanente";

function volverAlMenu() {
  if (menuActual === "ocasional") irAOcasional();
  else irAHome();
}

function irAOcasional() {
  $("#ocasional-conductor").textContent = state.conductor;
  $("#ocasional-identificacion").textContent = state.identificacion;
  $("#ocasional-placa").textContent = state.placa;
  actualizarBadgeCola();
  showView("view-ocasional");
}

function abrirNovedad() {
  $("#novedad-placa").value = state.placa || "";
  showView("view-novedad");
}

// Tamizaje preventivo (v1.7.0+): las tres partes están dentro de la app
// (mod-teorica.js, mod-headsense.js, mod-psicotest.js). Aquí se muestra el
// estado de cada una para el conductor actual.
async function irAPrueba() {
  $("#prueba-nombre").textContent = state.conductor || "--";
  $("#prueba-placa").textContent = state.placa || "--";
  if (ModTeorica.hayPendiente()) return ModTeorica.abrir();
  showView("view-prueba");
  if (typeof Refuerzo !== "undefined") Refuerzo.pintarLista();   // v1.14.1: refuerzo sin esperar 3 intentos
  ModLegal.pintarPrueba();   // v1.10.0: autorización de datos sensibles antes de la prueba
  Tamizaje.pintarPrueba();

  const ultimos = PruebasComun.ultimos();
  const estado = (el, texto, ok) => {
    el.textContent = texto;
    el.className = `estado-parte ${ok === true ? "ok" : ok === false ? "alerta" : ""}`;
  };
  const t = ultimos.teorica;
  // v1.13.0: tras 3 intentos fuera de la referencia, la parte queda en refuerzo
  const bloq = (p) => typeof Refuerzo !== "undefined" && Refuerzo.bloqueado(p);
  const REF = " · 🔒 haz el refuerzo para un nuevo intento";
  estado($("#estado-teorica"), t ? `${t.resumen.dentro_referencia ? "✓ Aprobada" : "No aprobada"} · ${t.resumen.puntaje_pct}%${bloq("teorica") ? REF : ""}` : "Pendiente", t ? t.resumen.dentro_referencia : null);
  const hechas = ["reaccion", "bimanual", "anticipacion"].filter((id) => ultimos[id]);
  const bien = hechas.filter((id) => ultimos[id].resumen.dentro_referencia).length;
  const bloqPsico = ["reaccion", "bimanual", "anticipacion"].some(bloq);
  estado($("#estado-psicotest"), hechas.length ? `${hechas.length} de 3 realizadas · ${bien} dentro de referencia${bloqPsico ? REF : ""}` : "Pendiente", hechas.length === 3 ? bien === 3 : null);
  if (typeof Reporte !== "undefined") Reporte.pintar();
  try {
    const hs = await ModHeadsense.ultimo();
    if (!hs) {
      estado($("#estado-headsense"), "Pendiente", null);
    } else {
      const veh = TELEMETRIA_CONFIG.VEHICULOS.find((v) => v.id === hs.tipo_vehiculo);
      const met = hs.metricas || {};
      const detalle = hs.perfil === "B"
        ? `riesgo ${{ bajo: "bajo", medio: "medio", alto: "alto" }[met.nivel_riesgo] || "--"} · ${met.eventos_por_hora ?? "--"} eventos/h`
        : `${met.pct_riesgo ?? "--"}% en postura de riesgo`;
      const corto = !hs.modo_demo && !recorridoSuficiente(met.duracion_seg);
      if (corto) return estado($("#estado-headsense"), `⏱ Último recorrido de ${Math.round((met.duracion_seg || 0) / 60)} min: muy corto, no se califica. Haz uno de al menos ${TELEMETRIA_CONFIG.DURACION_MIN_RECORRIDO_MIN} min`, false);
      estado($("#estado-headsense"), `${veh ? veh.icono + " " : ""}Última medición: ${new Date(hs.inicio).toLocaleDateString()} · ${detalle}${bloq("practica") ? REF : ""}`, null);
    }
  } catch (e) {
    estado($("#estado-headsense"), "Pendiente", null);
  }
}

function cambiarConductor() {
  Object.values(STORAGE_KEYS).forEach((k) => { if (k !== STORAGE_KEYS.QUEUE) localStorage.removeItem(k); });
  state.conductor = state.identificacion = state.placa = state.correo = state.celular = null;
  renderInicio();
}

/* ---------- Home ---------- */

function irAHome() {
  $("#home-conductor").textContent = state.conductor;
  $("#home-identificacion").textContent = state.identificacion;
  $("#home-placa").textContent = state.placa;
  $("#home-cliente").textContent = VIALIX_CONFIG.NOMBRE_CLIENTE;
  actualizarBadgeCola();
  $("#home-estado").classList.add("hidden");
  showView("view-home");
}

/* ---------- Enfoque mental ---------- */

let focoInterval = null;

function iniciarEnfoqueMental() {
  showView("view-enfoque");
  let segundosTotal = VIALIX_CONFIG.DURACION_ENFOQUE_MENTAL;
  let segundosRestantes = segundosTotal;
  const circulo = $("#respiracion-circulo");
  const texto = $("#respiracion-texto");
  const contador = $("#respiracion-contador");

  const ciclo = ["Inhala…", "Sostén…", "Exhala…"];
  let fase = 0;
  let faseContador = 0;

  clearInterval(focoInterval);
  circulo.classList.remove("inhala", "exhala");
  texto.textContent = ciclo[0];
  circulo.classList.add("inhala");

  focoInterval = setInterval(() => {
    segundosRestantes--;
    contador.textContent = segundosRestantes;

    faseContador++;
    if (faseContador >= 4) {
      faseContador = 0;
      fase = (fase + 1) % ciclo.length;
      texto.textContent = ciclo[fase];
      circulo.classList.toggle("inhala", fase === 0);
      circulo.classList.toggle("exhala", fase === 2);
    }

    if (segundosRestantes <= 0) {
      clearInterval(focoInterval);
      irACategorias();
    }
  }, 1000);

  contador.textContent = segundosRestantes;
}

function saltarEnfoqueMental() {
  clearInterval(focoInterval);
  irACategorias();
}

/* ---------- Panel de categorías de chequeo ---------- */

function irACategorias() {
  renderCategorias();
  showView("view-categorias");
}

function renderCategorias() {
  const cont = $("#categorias-lista");
  cont.innerHTML = "";
  VIALIX_CONFIG.CATEGORIAS_CHEQUEO.forEach((cat) => {
    const link = document.createElement("a");
    link.className = "categoria-item";
    link.href = cat.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.innerHTML = `
      <span class="categoria-icono">${escHTML(cat.icono || "🚙")}</span>
      <span>${escHTML(cat.nombre)}</span>
    `;
    cont.appendChild(link);
  });
}

/* ---------- Reporte de novedad independiente ---------- */

async function enviarNovedadLibre() {
  const placa = $("#novedad-placa").value.trim().toUpperCase();
  const descripcion = $("#novedad-descripcion").value.trim();
  const severidad = $("#novedad-severidad").value;
  const fotoInput = $("#novedad-foto");

  if (!descripcion) {
    alert("Describe brevemente la novedad.");
    return;
  }

  showView("view-enviando");
  const geo = await getGeo();
  let fotoBase64 = "";

  if (fotoInput.files && fotoInput.files[0]) {
    fotoBase64 = await fileToBase64(fotoInput.files[0]);
  }

  const payload = {
    tipo: "novedad",
    timestamp: nowISO(),
    placa: placa,
    conductor: state.conductor,
    identificacion: state.identificacion,
    item: "reporte_libre",
    descripcion,
    severidad,
    foto_base64: fotoBase64,
    lat: geo ? geo.lat : "",
    lng: geo ? geo.lng : ""
  };

  await sendToBackend(payload);
  $("#novedad-placa").value = state.placa || "";
  $("#novedad-descripcion").value = "";
  fotoInput.value = "";
  actualizarBadgeCola();
  showView("view-novedad-enviada");
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ---------- Registro de recorrido ---------- */

const RECORRIDO_LABELS = {
  inicio: "Inicio de Recorrido",
  gestion: "Registro de Gestión",
  fin: "Fin de Recorrido"
};

function irARecorrido() {
  $("#recorrido-placa").value = state.placa || "";
  $("#recorrido-estado").classList.add("hidden");
  showView("view-recorrido");
}

/* ---------- Riesgo en ruta (Resolución 40595/2022, ítem 15) ---------- */

let nivelRiesgoSeleccionado = null;

function irARiesgoRuta() {
  const sel = $("#riesgo-tipo");
  if (!sel.dataset.listo) {
    sel.innerHTML = VIALIX_CONFIG.TIPOS_RIESGO_RUTA.map((t) => `<option value="${escHTML(t)}">${escHTML(t)}</option>`).join("");
    sel.dataset.listo = "1";
  }
  $("#riesgo-placa").value = state.placa || "";
  $("#riesgo-descripcion").value = "";
  nivelRiesgoSeleccionado = null;
  $all(".btn-nivel-riesgo").forEach((b) => b.classList.remove("seleccionado"));
  $("#btn-enviar-riesgo").disabled = true;
  $("#btn-cancelar-riesgo").textContent = menuActual === "ocasional" ? "← Volver al recorrido" : "← Volver al inicio";
  showView("view-riesgo-ruta");
}

// v1.16.0: el permanente abre "Riesgo en Ruta" desde su menú; el ocasional, desde el recorrido
function volverDeRiesgo() {
  if (menuActual === "ocasional") showView("view-recorrido");
  else irAHome();
}

function elegirNivelRiesgo(boton) {
  nivelRiesgoSeleccionado = boton.dataset.nivel;
  $all(".btn-nivel-riesgo").forEach((b) => b.classList.remove("seleccionado"));
  boton.classList.add("seleccionado");
  $("#btn-enviar-riesgo").disabled = false;
}

async function enviarRiesgoRuta() {
  if (!nivelRiesgoSeleccionado) return;
  const boton = $("#btn-enviar-riesgo");
  boton.disabled = true;
  boton.textContent = "Guardando…";

  const placa = $("#riesgo-placa").value.trim().toUpperCase();
  const geo = await getGeo();
  const payload = {
    tipo: "riesgo_ruta",
    timestamp: nowISO(),
    placa: placa,
    conductor: state.conductor,
    identificacion: state.identificacion,
    tipo_riesgo: $("#riesgo-tipo").value,
    nivel: nivelRiesgoSeleccionado,
    descripcion: $("#riesgo-descripcion").value.trim(),
    lat: geo ? geo.lat : "",
    lng: geo ? geo.lng : ""
  };

  const resultado = await sendToBackend(payload);
  actualizarBadgeCola();

  boton.disabled = false;
  boton.textContent = "Guardar riesgo";

  volverDeRiesgo();
  const estado = $(menuActual === "ocasional" ? "#recorrido-estado" : "#home-estado");
  estado.textContent = `Riesgo "${payload.tipo_riesgo}" (${payload.nivel}) registrado${resultado.offline ? " — pendiente por sincronizar" : ""}.`;
  estado.classList.remove("hidden");
}

async function registrarRecorrido(tipo, boton) {
  const textoOriginal = boton.querySelector("span:last-child").textContent;
  boton.disabled = true;
  boton.querySelector("span:last-child").textContent = "Guardando…";

  const placa = $("#recorrido-placa").value.trim().toUpperCase();
  const geo = await getGeo();
  const payload = {
    tipo: "recorrido",
    subtipo: tipo,
    timestamp: nowISO(),
    placa: placa,
    conductor: state.conductor,
    identificacion: state.identificacion,
    lat: geo ? geo.lat : "",
    lng: geo ? geo.lng : ""
  };

  const resultado = await sendToBackend(payload);
  actualizarBadgeCola();

  const estado = $("#recorrido-estado");
  estado.textContent = `${RECORRIDO_LABELS[tipo]} registrado a las ${new Date().toLocaleTimeString()}${resultado.offline ? " (pendiente por sincronizar)" : ""}`;
  estado.classList.remove("hidden");

  boton.querySelector("span:last-child").textContent = textoOriginal;
  boton.disabled = false;
}

/* ---------- Micro-formación ---------- */

function abrirFormacion() {
  const tips = VIALIX_CONFIG.MICRO_FORMACION;
  const idx = Math.floor(Math.random() * tips.length);
  $("#formacion-texto").textContent = tips[idx];
  $("#formacion-idx").value = idx;
  showView("view-formacion");
}

async function confirmarFormacion() {
  const idx = $("#formacion-idx").value;
  const payload = {
    tipo: "formacion",
    timestamp: nowISO(),
    conductor: state.conductor,
    identificacion: state.identificacion,
    placa: state.placa || "",
    tip_id: idx,
    tip_texto: VIALIX_CONFIG.MICRO_FORMACION[idx]
  };
  await sendToBackend(payload);
  actualizarBadgeCola();
  irAHome();
}

/* ---------- Inicialización ---------- */

document.addEventListener("DOMContentLoaded", () => {
  // v1.9.4: el "Modo demostración" (datos simulados) no se muestra a los conductores;
  // solo aparece si la app se abre con ?demo=1 (para pruebas del administrador).
  if (new URLSearchParams(location.search).has("demo")) {
    $all(".solo-demo").forEach((el) => el.classList.remove("hidden"));
  }
  // Lo primero que se ve al escanear el sticker es la pantalla de EMERGENCIAS.
  state.conductor = localStorage.getItem(STORAGE_KEYS.CONDUCTOR);
  state.identificacion = localStorage.getItem(STORAGE_KEYS.IDENTIFICACION);
  state.placa = localStorage.getItem(STORAGE_KEYS.PLACA);
  state.correo = localStorage.getItem(STORAGE_KEYS.CORREO);
  state.celular = localStorage.getItem(STORAGE_KEYS.CELULAR);
  // Quien ya se registró vio antes la explicación: se actualiza la ubicación en silencio.
  // A quien es nuevo no se le pide nada hasta explicarle por qué.
  if (state.conductor) refrescarUbicacion();
  renderLlamadas("#emergencia-llamadas");
  $("#btn-siniestro-form").href = VIALIX_CONFIG.URL_SINIESTRO_VIAL;
  renderInicio();
  actualizarBadgeCola();

  // Emergencias viales: ventana oculta hasta que se toque el botón central de la barra;
  // se cierra con la X, tocando fuera o con el mismo botón
  $("#btn-emergencias-viales").addEventListener("click", () => ($("#modal-emergencia").classList.contains("active") ? cerrarEmergencias() : abrirEmergencias()));
  $("#modal-emergencia").addEventListener("click", (e) => { if (e.target === e.currentTarget) cerrarEmergencias(); });
  $("#btn-cerrar-emergencia-x").addEventListener("click", cerrarEmergencias);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarEmergencias(); });
  $("#btn-hay-heridos").addEventListener("click", () => mostrarGuiaEmergencia(true));
  $("#btn-no-heridos").addEventListener("click", () => mostrarGuiaEmergencia(false));

  // Validación del conductor: cada tipo abre su propio menú
  $("#btn-guardar-datos").addEventListener("click", guardarDatos);
  $("#btn-activar-ubicacion").addEventListener("click", activarUbicacion);
  $("#btn-barra-inicio").addEventListener("click", irAInicioBarra);
  $("#btn-tipo-recurrente").addEventListener("click", () => elegirTipo("permanente"));
  $("#btn-tipo-ocasional").addEventListener("click", () => elegirTipo("ocasional"));
  $("#btn-volver-tipo").addEventListener("click", renderInicio);
  $("#btn-iniciar-prueba").addEventListener("click", irAPrueba);
  // v1.15.0: la guía son páginas aparte que abren en la misma pestaña; su enlace
  // "← Volver a la app" regresa a esta bienvenida.
  $("#btn-guia").addEventListener("click", () => { location.href = "guia/index.html"; });
  // v1.13.0: con 3 intentos fuera de la referencia, primero el refuerzo
  $("#btn-ir-teorica").addEventListener("click", () => (typeof Refuerzo !== "undefined" && Refuerzo.bloqueado("teorica") && !ModTeorica.hayPendiente()) ? Refuerzo.abrir("teorica") : ModTeorica.abrir());
  $("#btn-ir-headsense").addEventListener("click", () => ModTelemetria.abrir());
  $("#btn-ir-psicotest").addEventListener("click", () => ModPsicotest.abrir());
  $("#btn-volver-prueba").addEventListener("click", volverABienvenida);
  $("#btn-formulario-ocasional").href = VIALIX_CONFIG.URL_FORMULARIO_OCASIONAL;
  $("#btn-actualizar-datos").href = VIALIX_CONFIG.URL_ACTUALIZACION_DATOS;

  // v1.15.2: "Volver al inicio" regresa a la bienvenida sin borrar los datos
  $("#btn-volver-bienvenida").addEventListener("click", volverABienvenida);

  $("#btn-iniciar-chequeo").addEventListener("click", iniciarEnfoqueMental);
  $("#btn-saltar-enfoque").addEventListener("click", saltarEnfoqueMental);

  $("#btn-volver-home-categorias").addEventListener("click", volverAlMenu);

  $("#btn-reportar-novedad").addEventListener("click", abrirNovedad);
  $("#btn-enviar-novedad").addEventListener("click", enviarNovedadLibre);
  $("#btn-cancelar-novedad").addEventListener("click", volverAlMenu);
  $("#btn-volver-home-novedad").addEventListener("click", volverAlMenu);

  $("#btn-formacion").addEventListener("click", abrirFormacion);
  $("#btn-confirmar-formacion").addEventListener("click", confirmarFormacion);

  $("#btn-volver-home-recorrido").addEventListener("click", volverAlMenu);
  $("#btn-recorrido-inicio").addEventListener("click", (e) => registrarRecorrido("inicio", e.currentTarget));
  $("#btn-recorrido-gestion").addEventListener("click", (e) => registrarRecorrido("gestion", e.currentTarget));
  $("#btn-recorrido-fin").addEventListener("click", (e) => registrarRecorrido("fin", e.currentTarget));

  // v1.16.0: el chequeo está en los dos menús; el recorrido, solo en el del conductor ocasional
  $("#btn-ocasional-chequeo").addEventListener("click", iniciarEnfoqueMental);
  $("#btn-ocasional-recorrido").addEventListener("click", irARecorrido);

  $("#btn-riesgo-ruta").addEventListener("click", irARiesgoRuta);
  $("#btn-cancelar-riesgo").addEventListener("click", volverDeRiesgo);
  $("#btn-riesgo-permanente").addEventListener("click", irARiesgoRuta);
  $all(".btn-nivel-riesgo").forEach((b) => b.addEventListener("click", () => elegirNivelRiesgo(b)));
  $("#btn-enviar-riesgo").addEventListener("click", enviarRiesgoRuta);

  window.addEventListener("online", reintentarCola);
  reintentarCola();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      // Cada vez que se abre la app, obliga a revisar si hay una versión
      // nueva en el servidor (por defecto los navegadores pueden tardar
      // horas en revisar por su cuenta, y eso dejaría a los conductores
      // usando una versión vieja sin darse cuenta).
      reg.update();
    }).catch(console.warn);

    let recargando = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (recargando) return;
      recargando = true;
      // No recargar en plena prueba o medición: se perderían los datos.
      // La versión nueva se carga al terminar (o la próxima vez que se abra).
      if (window.VIALIX_PRUEBA_EN_CURSO) {
        const esperar = setInterval(() => {
          if (!window.VIALIX_PRUEBA_EN_CURSO) {
            clearInterval(esperar);
            window.location.reload();
          }
        }, 2000);
        return;
      }
      window.location.reload();
    });
  }
});
