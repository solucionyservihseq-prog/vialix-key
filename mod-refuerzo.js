/* ============================================================
   VIALIX KEY v1.13.0 - Módulo de refuerzo
   ------------------------------------------------------------
   Solo para quien queda FUERA de la referencia: después del tercer
   intento de una parte sin lograrla, esa parte se bloquea hasta que
   complete su refuerzo. Al terminarlo se habilitan otros 3 intentos.
   v1.14.1: también se puede hacer antes, sin esperar los 3 intentos.
   - Evaluación de conocimiento: repaso de cada pregunta que falló,
     con un ejemplo aplicado, y ejercicio hasta responderlas bien.
   - Psicomotrices: por qué importa, ejercicios para la casa y dos
     entrenamientos en la app (no cuentan como intento).
   - Prueba práctica: recomendaciones según los eventos de su último
     recorrido y un quiz de conducción segura.
   El refuerzo queda registrado en la hoja de PSICOTEST (pestaña
   "Refuerzos") como evidencia de la capacitación.
   ============================================================ */

const Refuerzo = (() => {
  const esc = (t) => PruebasComun.esc(t);
  const CFG = () => TAMIZAJE_CONFIG.REFUERZO;
  const NOMBRE = (p) => TAMIZAJE_CONFIG.NOMBRES_PARTES[p] || p;
  const DIA = 24 * 60 * 60 * 1000;
  const PSICO = ["reaccion", "bimanual", "anticipacion"];
  let sesion = null;   // { parte, inicio, rondas, detalle }

  /* ---------- Estado: ¿debe hacer refuerzo? ---------- */

  function ultimoRefuerzo(parte, todos) {
    return todos.filter((r) => r.prueba === "refuerzo" && r.resumen && r.resumen.parte === parte).pop() || null;
  }

  function estado(parte, id = state.identificacion) {
    const todos = PruebasComun.todos(id);
    const ref = ultimoRefuerzo(parte, todos);
    const limite = new Date(Date.now() - TAMIZAJE_CONFIG.VIGENCIA_DIAS * DIA).toISOString();
    const desde = ref && ref.fecha > limite ? ref.fecha : limite;
    const intentos = todos.filter((r) => r.prueba === parte && r.fecha > desde);
    const ultimo = intentos[intentos.length - 1] || null;
    const bloqueado = intentos.length >= CFG().INTENTOS_ANTES_DE_REFUERZO && !!ultimo && !ultimo.resumen.dentro_referencia;
    return { intentos: intentos.length, ultimo, bloqueado, refuerzos: todos.filter((r) => r.prueba === "refuerzo" && r.resumen && r.resumen.parte === parte).length };
  }

  const bloqueado = (parte) => !!state.identificacion && estado(parte).bloqueado;

  /* ---------- v1.14.1: refuerzo voluntario ---------- */

  // Partes con algo por reforzar según el último intento guardado en este celular.
  // La evaluación de conocimiento también cuenta si la aprobó con preguntas falladas.
  function sugeridos(id = state.identificacion) {
    if (!id) return [];
    const todos = PruebasComun.todos(id);
    return TAMIZAJE_CONFIG.PARTES.map((parte) => {
      const ultimo = todos.filter((r) => r.prueba === parte).pop();
      if (!ultimo) return null;
      const fuera = !ultimo.resumen.dentro_referencia;
      if (!fuera && !(parte === "teorica" && ultimo.resumen.preguntas_falladas)) return null;
      const ref = ultimoRefuerzo(parte, todos);
      return { parte, fuera, hecho: !!ref && ref.fecha > ultimo.fecha };
    }).filter(Boolean);
  }

  // ¿Le quedó alguna parte fuera de la referencia? Entonces puede volver a entrar a la prueba
  const puedeRepetir = (id) => sugeridos(id).some((s) => s.fuera);

  function pintarLista() {
    const lista = sugeridos();
    $("#refuerzo-bloque").classList.toggle("hidden", !lista.length);
    $("#refuerzo-lista").innerHTML = lista.map((s) => `
      <button type="button" class="prueba-item" data-refuerzo="${s.parte}">
        <span class="prueba-icono">💪</span>
        <span class="prueba-texto"><strong>${esc(NOMBRE(s.parte))}</strong><span class="pildora ${s.hecho ? "ok" : "alerta"}">${s.hecho ? (s.fuera ? "✓ Refuerzo hecho · ya puedes repetir" : "✓ Refuerzo hecho") : "Refuerzo disponible"}</span></span>
        <span class="prueba-flecha">›</span>
      </button>`).join("");
  }

  // Lista de refuerzos hechos (para el reporte PDF)
  function realizados(id = state.identificacion) {
    return PruebasComun.todos(id).filter((r) => r.prueba === "refuerzo");
  }

  /* ---------- Pantalla ---------- */

  function abrir(parte) {
    sesion = { parte, inicio: new Date(), rondas: 0, detalle: "" };
    $("#ref-titulo").textContent = `Refuerzo · ${NOMBRE(parte)}`;
    showView("view-refuerzo");
    window.scrollTo(0, 0);
    if (parte === "teorica") return teorica();
    if (PSICO.includes(parte)) return psicomotriz();
    return practica();
  }

  const cont = () => $("#ref-contenido");

  function cabecera() {
    const e = estado(sesion.parte);
    if (!e.bloqueado) return `<div class="ref-aviso">💪 Este refuerzo es corto y está hecho con <strong>tus</strong> resultados. Hazlo con calma, sentado y sin conducir: te ayuda a conducir más seguro.</div>`;   // v1.14.1
    return `<div class="ref-aviso">🔒 Presentaste esta parte ${e.intentos} veces sin quedar dentro de la referencia. Antes de un nuevo intento, haz este refuerzo: es corto y está hecho con <strong>tus</strong> resultados. Al terminar se habilitan otros ${CFG().INTENTOS_ANTES_DE_REFUERZO} intentos.</div>`;
  }

  /* ---------- Quiz reutilizable: repite las falladas hasta acertarlas ---------- */
  // preguntas: [{ enunciado, opciones: [..], correcta: índice, retro }]
  function quiz(caja, preguntas, alTerminar) {
    const cola = preguntas.map((p, i) => ({ ...p, i }));
    let aciertosPrimera = 0;
    const falladas = new Set();
    const total = preguntas.length;
    function pintar() {
      if (!cola.length) return alTerminar({ total, aciertosPrimera });
      const p = cola[0];
      const orden = p.opciones.map((_, k) => k).sort(() => Math.random() - 0.5);
      caja.innerHTML = `
        <p class="ref-progreso">${falladas.size ? `Te faltan ${cola.length} de ${total} por acertar` : `Pregunta ${total - cola.length + 1} de ${total}`}</p>
        <p class="ref-enunciado">${esc(p.enunciado)}</p>
        <div class="ref-opciones">${orden.map((k) => `<button type="button" class="ref-opcion" data-k="${k}">${esc(p.opciones[k])}</button>`).join("")}</div>
        <div class="ref-retro hidden"></div>`;
      caja.querySelectorAll(".ref-opcion").forEach((b) => b.addEventListener("click", () => {
        const k = Number(b.dataset.k);
        const bien = k === p.correcta;
        caja.querySelectorAll(".ref-opcion").forEach((x) => {
          x.disabled = true;
          if (Number(x.dataset.k) === p.correcta) x.classList.add("correcta");
        });
        if (!bien) b.classList.add("incorrecta");
        const retro = caja.querySelector(".ref-retro");
        retro.innerHTML = `<p><strong>${bien ? "✓ ¡Correcto!" : "Esa no es. La correcta está marcada en verde."}</strong></p><p>${esc(p.retro || "")}</p>
          <button type="button" class="btn-primario ref-siguiente">${bien && cola.length === 1 ? "Terminar" : bien ? "Siguiente" : "Entendido, sigo"}</button>`;
        retro.classList.remove("hidden");
        retro.querySelector(".ref-siguiente").addEventListener("click", () => {
          const actual = cola.shift();
          if (bien) { if (!falladas.has(actual.i)) aciertosPrimera++; }
          else { falladas.add(actual.i); cola.push(actual); }   // vuelve al final: hay que acertarla
          pintar();
          caja.scrollIntoView({ block: "start", behavior: "smooth" });
        });
      }));
    }
    pintar();
  }

  /* ---------- 1. Evaluación de conocimiento ---------- */

  function preguntasFalladas() {
    const ult = estado("teorica").ultimo;
    const r = (ult && ult.resumen) || {};
    let ids = String(r.preguntas_falladas || "").split(",").map(Number).filter(Boolean);
    if (!ids.length && r.temas_a_reforzar) {   // intentos guardados antes de la v1.13.0
      const temas = Object.keys(TEORICA_TEMAS).filter((t) => r.temas_a_reforzar.includes(TEORICA_TEMAS[t].nombre));
      ids = TEORICA_PREGUNTAS.filter((p) => temas.includes(p.tema)).map((p) => p.n);
    }
    if (!ids.length) ids = TEORICA_PREGUNTAS.map((p) => p.n);
    return TEORICA_PREGUNTAS.filter((p) => ids.includes(p.n));
  }

  function teorica() {
    const preguntas = preguntasFalladas();
    const letra = (l) => "ABCD".indexOf(l);
    sesion.detalle = `Preguntas repasadas: ${preguntas.map((p) => p.n).join(", ")}`;
    const temas = [...new Set(preguntas.map((p) => p.tema))];
    cont().innerHTML = `${cabecera()}
      <h2>Paso 1 · Repasa lo que fallaste</h2>
      <p class="texto-ayuda">${preguntas.length} pregunta${preguntas.length > 1 ? "s" : ""} de ${temas.length} tema${temas.length > 1 ? "s" : ""}. Lee cada una con calma.</p>
      ${temas.map((t) => `
        <div class="ref-tema">
          <h3>${esc(TEORICA_TEMAS[t].nombre)}</h3>
          <p>${esc(TEORICA_TEMAS[t].rec)}</p>
          ${REFUERZO_EJEMPLOS[t] ? `<div class="ref-ejemplo"><strong>Ejemplo en la vía:</strong> ${esc(REFUERZO_EJEMPLOS[t])}</div>` : ""}
          ${preguntas.filter((p) => p.tema === t).map((p) => `
            <div class="ref-pregunta">
              <p class="ref-enunciado">${esc(p.enunciado)}</p>
              <p class="ref-correcta">✓ ${esc(p.opciones[letra(p.correcta)])}</p>
              <p class="texto-ayuda">${esc(p.retro)}${p.ref ? ` <em>(${esc(p.ref)})</em>` : ""}</p>
            </div>`).join("")}
        </div>`).join("")}
      <button type="button" id="btn-ref-ejercicio" class="btn-primario">Ya repasé · hacer el ejercicio</button>
      <div id="ref-quiz"></div>`;
    $("#btn-ref-ejercicio").addEventListener("click", () => {
      $("#btn-ref-ejercicio").classList.add("hidden");
      const caja = $("#ref-quiz");
      caja.innerHTML = `<h2>Paso 2 · Ejercicio</h2><div id="ref-quiz-caja"></div>`;
      caja.scrollIntoView({ block: "start", behavior: "smooth" });
      quiz($("#ref-quiz-caja"), preguntas.map((p) => ({ enunciado: p.enunciado, opciones: p.opciones, correcta: letra(p.correcta), retro: p.retro })),
        (r) => completar(`${sesion.detalle} · acertó ${r.aciertosPrimera} de ${r.total} al primer intento`));
    });
  }

  /* ---------- 2. Psicomotrices ---------- */

  function psicomotriz() {
    const parte = sesion.parte;
    const c = REFUERZO_PSICO[parte];
    const rondas = CFG().RONDAS_PRACTICA_PSICOMOTRIZ;
    const ult = estado(parte).ultimo;
    const recs = ult ? Pruebas.recomendaciones(parte, ult.resumen) : [];
    cont().innerHTML = `${cabecera()}
      <div class="ref-tema">
        <h3>¿Por qué importa?</h3>
        <p>${esc(c.porque)}</p>
      </div>
      ${recs.length ? `<div class="ref-tema"><h3>Lo que mostró tu último intento</h3><ul>${recs.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
      <div class="ref-tema">
        <h3>Ejercicios para practicar (fuera de la app)</h3>
        <ul>${c.ejercicios.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      </div>
      <div class="ref-tema">
        <h3>Entrenamiento en la app</h3>
        <p>${esc(c.consejo)}</p>
        <p class="texto-ayuda">Es una versión corta de la prueba. <strong>No cuenta como intento</strong> ni se envía a la hoja.</p>
        <div id="ref-rondas"></div>
      </div>`;
    pintarRondas();
  }

  function pintarRondas(ultimaRonda) {
    const parte = sesion.parte;
    const total = CFG().RONDAS_PRACTICA_PSICOMOTRIZ;
    const caja = $("#ref-rondas");
    if (!caja) return;
    const listo = sesion.rondas >= total;
    caja.innerHTML = `
      ${ultimaRonda ? `<div class="ref-feedback ${ultimaRonda.ok ? "ok" : ""}">Entrenamiento ${sesion.rondas}: ${esc(ultimaRonda.texto)}</div>` : ""}
      <p class="ref-progreso">${Math.min(sesion.rondas, total)} de ${total} entrenamientos hechos</p>
      ${listo
        ? `<button type="button" id="btn-ref-terminar" class="btn-primario">Terminar el refuerzo</button>`
        : `<button type="button" id="btn-ref-practicar" class="btn-primario">▶ Entrenamiento ${sesion.rondas + 1} de ${total}</button>`}`;
    if (listo) $("#btn-ref-terminar").addEventListener("click", () => completar(sesion.detalle || `${total} entrenamientos`));
    else $("#btn-ref-practicar").addEventListener("click", () => {
      ModPsicotest.practicar(parte, {
        alTerminar(datos) {
          sesion.rondas++;
          const fb = feedbackPsico(parte, datos.resumen);
          sesion.detalle = `${sesion.detalle ? sesion.detalle + " · " : ""}E${sesion.rondas}: ${fb.corto}`;
          showView("view-refuerzo");
          psicomotriz();
          pintarRondas(fb);
          $("#ref-rondas").scrollIntoView({ block: "center" });
        },
        alSalir() { showView("view-refuerzo"); psicomotriz(); }
      });
    });
  }

  function feedbackPsico(parte, r) {
    const ok = !!r.dentro_referencia;
    const sinDatos = parte === "anticipacion" ? r.error_medio_abs_pct == null : parte === "reaccion" ? r.tiempo_medio_ms == null : false;
    if (sinDatos) return { ok: false, corto: "sin respuestas", texto: "no registramos respuestas: toca la pantalla en cada intento. Repite con calma." };
    if (parte === "reaccion") return { ok, corto: `${r.tiempo_medio_ms ?? "--"} ms, ${r.errores_totales} errores`, texto: `tiempo medio ${r.tiempo_medio_ms ?? "--"} ms y ${r.errores_totales} errores. ${ok ? "¡Dentro de la referencia!" : "Sigue: primero identifica el color y luego toca."}` };
    if (parte === "bimanual") return { ok, corto: `${r.pct_dentro_total}% dentro`, texto: `${r.pct_dentro_total}% del tiempo dentro del camino y ${r.salidas_totales} salidas. ${ok ? "¡Dentro de la referencia!" : "Mira un poco más adelante del camino para anticipar las curvas."}` };
    return { ok, corto: `error ${r.error_medio_abs_pct ?? "--"}%`, texto: `error medio ${r.error_medio_abs_pct ?? "--"}% del tiempo oculto (${r.tendencia || "--"}). ${ok ? "¡Dentro de la referencia!" : "Fíjate en la velocidad de la bolita antes de que entre al túnel y cuenta mentalmente."}` };
  }

  /* ---------- 3. Prueba práctica ---------- */

  async function practica() {
    let sesionTel = null;
    try { sesionTel = await ModHeadsense.ultimo(); } catch (e) { /* sin historial */ }
    const perfilB = !sesionTel || sesionTel.perfil === "B";
    const m = (sesionTel && sesionTel.metricas) || {};
    let recs = [];
    if (sesionTel && perfilB && typeof Chasis !== "undefined") recs = Chasis.recomendaciones(m, sesionTel.tipo_vehiculo);
    const preguntas = perfilB ? REFUERZO_PRACTICA.moto : REFUERZO_PRACTICA.vehiculo;
    sesion.detalle = sesionTel ? `Último recorrido: riesgo ${m.nivel_riesgo || "--"}` : "Sin recorrido guardado en el celular";
    cont().innerHTML = `${cabecera()}
      <div class="ref-tema">
        <h3>Lo que mostró tu último recorrido</h3>
        ${sesionTel
          ? `<p>Nivel de riesgo: <strong>${esc(m.nivel_riesgo || "--")}</strong>${perfilB ? ` · ${m.frenadas_bruscas ?? 0} frenadas bruscas · ${m.aceleraciones_bruscas ?? 0} aceleraciones bruscas · ${m.inclinaciones_extremas ?? 0} curvas muy inclinadas · ${m.zigzags ?? 0} zigzag` : ` · ${m.pct_riesgo ?? "--"}% del tiempo en postura de riesgo`}</p>`
          : `<p class="texto-ayuda">No encontramos el recorrido en este celular. Repasa las claves de conducción segura.</p>`}
        ${recs.length ? `<ul>${recs.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
      </div>
      <div class="ref-tema">
        <h3>Claves de conducción segura</h3>
        <ul>${(perfilB ? REFUERZO_CLAVES.moto : REFUERZO_CLAVES.vehiculo).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      </div>
      <button type="button" id="btn-ref-ejercicio" class="btn-primario">Ya repasé · hacer el ejercicio</button>
      <div id="ref-quiz"></div>`;
    $("#btn-ref-ejercicio").addEventListener("click", () => {
      $("#btn-ref-ejercicio").classList.add("hidden");
      $("#ref-quiz").innerHTML = `<h2>Ejercicio</h2><div id="ref-quiz-caja"></div>`;
      quiz($("#ref-quiz-caja"), preguntas, (r) => completar(`${sesion.detalle} · quiz ${r.aciertosPrimera}/${r.total} al primer intento`));
    });
  }

  /* ---------- Fin ---------- */

  async function completar(detalle) {
    const parte = sesion.parte;
    const e = estado(parte);
    const ultimo = PruebasComun.ultimos()[parte];
    const repaso = !!ultimo && !!ultimo.resumen.dentro_referencia;   // v1.14.1: ya estaba dentro de la referencia
    const resumen = {
      parte,
      parte_nombre: NOMBRE(parte),
      intentos_previos: e.intentos,
      detalle: String(detalle || "").slice(0, 450),
      duracion_seg: Math.round((Date.now() - sesion.inicio.getTime()) / 1000),
      dentro_referencia: true,
      recomendaciones: ""
    };
    const r = PruebasComun.crearResultado("refuerzo", sesion.inicio, resumen, []);
    cont().innerHTML = `<div class="centrado"><div class="resultado-icono">✅</div><h2>¡Refuerzo completado!</h2>
      <p>${repaso ? `Repasaste los temas de <strong>${esc(NOMBRE(parte))}</strong>. ¡Aplícalos en la vía!` : `Ya puedes presentar de nuevo <strong>${esc(NOMBRE(parte))}</strong>. Tienes ${CFG().INTENTOS_ANTES_DE_REFUERZO} intentos.`}</p>
      <p id="ref-envio" class="estado-envio">Guardando…</p>
      <button type="button" id="btn-ref-ir" class="btn-primario">${repaso ? "Volver a la prueba" : "Presentar de nuevo"}</button></div>`;
    $("#btn-ref-ir").addEventListener("click", () => {
      if (repaso) return irAPrueba();
      if (parte === "teorica") ModTeorica.abrir();
      else if (PSICO.includes(parte)) ModPsicotest.abrir();
      else ModTelemetria.abrir();
    });
    await PruebasComun.registrar(r);
    const envio = PruebasComun.textoEnvio(r.id);
    const el = $("#ref-envio");
    if (el) { el.textContent = envio.texto.replace("Resultado", "Refuerzo"); el.className = `estado-envio ${envio.ok ? "ok" : ""}`; }
    sesion = null;
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#btn-ref-volver").addEventListener("click", irAPrueba);
    $("#refuerzo-lista").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-refuerzo]");
      if (b && !b.disabled) abrir(b.dataset.refuerzo);
    });
  });

  return { estado, bloqueado, abrir, realizados, puedeRepetir, pintarLista };
})();

/* ---------- Contenidos del refuerzo (editables) ---------- */

// Un ejemplo aplicado por tema de la evaluación de conocimiento
const REFUERZO_EJEMPLOS = {
  velocidad: "Vas por una avenida a 60 km/h y aparece la señal de zona escolar. Baja a 30 km/h ANTES de llegar al colegio: a 60 km/h necesitas unas cuatro veces más distancia para frenar que a 30 km/h.",
  alcohol: "Anoche te tomaste unas cervezas y hoy madrugas a trabajar. Aunque te sientas bien, el alcohol puede seguir en tu sangre. Con cualquier grado de alcoholemia hay sanción y suspensión de la licencia: si vas a conducir, no bebas la noche anterior.",
  distracciones: "Estás detenido en un semáforo y te llega un mensaje del supervisor. Si lo lees, cuando arranque el tráfico seguirás pensando en él y no verás al peatón que cruza tarde. Responde cuando estés estacionado en un lugar seguro.",
  distancia_clima: "Empieza a llover y el carro de adelante frena de repente. Usa la regla del poste: cuando él pase un poste, cuenta «mil uno, mil dos, mil tres» (en seco) o hasta «mil seis» (con lluvia) antes de que llegues tú.",
  senales: "Llegas a una esquina con PARE y no viene nadie. Igual debes detenerte por completo, mirar a ambos lados y luego seguir: el PARE obliga a detenerse siempre, no solo a bajar la velocidad.",
  vulnerables: "Un peatón empieza a cruzar por la cebra cuando el semáforo peatonal ya parpadea. Dale prelación y espera a que termine; nunca pases por delante ni por detrás de él.",
  documentos: "En la inspección preoperacional ves que la luz de freno no prende. No salgas: repórtalo en VIALIX KEY y repárala antes del recorrido. Sin luz de freno, el de atrás no sabe que vas a parar.",
  fatiga: "Llevas dos horas de recorrido y empiezas a bostezar y a parpadear lento. Subir el volumen o abrir la visera no sirve: detente en un lugar seguro y descansa 15 a 20 minutos antes de seguir.",
  espejos_postura: "Vas a cambiarte al carril izquierdo. El espejo se ve libre, pero una moto puede estar en tu punto ciego. Pon la direccional, gira la cabeza para confirmar y solo entonces cambia de carril.",
  emergencias: "Ves un choque y el motociclista está en el piso. Señaliza para protegerte, llama al 123 y no le quites el casco ni lo muevas, salvo que haya fuego o riesgo de otro choque."
};

const REFUERZO_PSICO = {
  reaccion: {
    porque: "A 60 km/h recorres casi 17 metros por segundo. Cada décima de segundo que tardas en reaccionar son 1,7 metros más antes de empezar a frenar. Y tocar con la luz amarilla muestra impulsividad: en la vía es el que acelera para «alcanzar» el semáforo.",
    ejercicios: [
      "Juego de la regla: otra persona sostiene una regla vertical y la suelta sin avisar; atrápala con dos dedos lo más rápido que puedas. Repite 10 veces con cada mano.",
      "Colores y acciones: alguien dice colores al azar; aplaude solo con «rojo» y quédate quieto con «amarillo». Entrena reaccionar y también frenarte.",
      "Duerme 7 a 8 horas antes de un turno de conducción: el cansancio es lo que más alarga el tiempo de reacción."
    ],
    consejo: "Mantén el dedo cerca de la pantalla, mira solo las luces y, ante la amarilla, no toques: frenarte también es reaccionar bien."
  },
  bimanual: {
    porque: "Conducir exige que cada mano haga una cosa distinta al mismo tiempo (manubrio, clutch, freno, direccionales). Si la coordinación falla, corriges tarde y te sales del carril, sobre todo en curvas o al esquivar un hueco.",
    ejercicios: [
      "Dibuja al mismo tiempo un círculo con una mano y un cuadrado con la otra, 1 minuto cada día.",
      "Rebota dos pelotas a la vez, una con cada mano, sin que se te caigan.",
      "Al conducir, mira lejos hacia donde vas, no justo frente a la llanta: así anticipas las curvas y corriges suave."
    ],
    consejo: "Sostén el celular con firmeza, mueve los pulgares despacio y mira un poco más adelante del camino para anticipar hacia dónde va."
  },
  anticipacion: {
    porque: "Calcular bien la velocidad de los demás es lo que decide si alcanzas a adelantar, a cruzar una intersección o a frenar a tiempo. Equivocarse en ese cálculo es una de las causas más comunes de choques en adelantamientos.",
    ejercicios: [
      "Desde un andén, mira un carro que se acerca y di en voz alta cuándo crees que llegará a una esquina; compara con lo que pasa. Hazlo 10 veces.",
      "En la vía, usa la regla de los 3 segundos con el vehículo de adelante: te obliga a medir distancias y velocidades todo el tiempo.",
      "Si dudas si alcanzas a adelantar o cruzar, no lo hagas: la duda ya es la respuesta."
    ],
    consejo: "Fíjate en la velocidad de la bolita antes de que entre al túnel y lleva la cuenta mentalmente mientras está oculta."
  }
};

const REFUERZO_CLAVES = {
  moto: [
    "Frena de forma progresiva y con los dos frenos; mira lejos para anticipar y no tener que frenar de golpe.",
    "Reduce la velocidad antes de la curva, con la moto derecha. Dentro de la curva, acelerador suave y constante.",
    "Acelera suave al arrancar: en intersecciones, el que arranca fuerte no alcanza a ver al que se pasa el semáforo.",
    "No zigzaguees entre los carros: estás en sus puntos ciegos y pueden cambiar de carril o abrir una puerta.",
    "Deja 2 a 3 segundos con el de adelante (el doble con lluvia) y usa siempre el equipo de protección completo."
  ],
  vehiculo: [
    "Revisa los espejos cada 5 a 8 segundos y gira la cabeza para ver el punto ciego antes de cambiar de carril.",
    "Ante bostezos, parpadeo lento o cabeceos, detente en un lugar seguro y descansa 15 a 20 minutos.",
    "Espalda apoyada, cabeza recta y apoyacabezas a la altura de la cabeza: una mala postura cansa y quita visión.",
    "Deja 2 a 3 segundos con el de adelante (el doble con lluvia).",
    "El celular, guardado: ni en el semáforo ni en el trancón."
  ]
};

const REFUERZO_PRACTICA = {
  moto: [
    { enunciado: "Vas a 40 km/h y el semáforo de adelante cambia a amarillo. ¿Qué haces?", opciones: ["Acelero para alcanzar a pasar", "Suelto el acelerador y freno de forma progresiva con los dos frenos", "Freno de golpe solo con el freno delantero", "Me paso por el carril del lado"], correcta: 1, retro: "El amarillo indica prepararse para detenerse. Frenar progresivo y con los dos frenos evita bloquear la llanta y que te choquen por detrás." },
    { enunciado: "¿Cuándo debes reducir la velocidad para tomar una curva?", opciones: ["Dentro de la curva, cuando ya estoy inclinado", "Antes de entrar, con la moto todavía derecha", "A la salida de la curva", "No hace falta si conozco la vía"], correcta: 1, retro: "Frenar inclinado reduce el agarre y puede hacerte caer. Reduce antes, mientras vas derecho, y mantén un acelerador suave dentro de la curva." },
    { enunciado: "En vía seca, ¿qué distancia mínima debes dejar con el vehículo de adelante?", opciones: ["1 segundo", "2 a 3 segundos", "Medio metro", "La que permita el tráfico"], correcta: 1, retro: "2 a 3 segundos en seco y el doble con lluvia. Es el tiempo que necesitas para reaccionar y frenar." },
    { enunciado: "¿Por qué es riesgoso zigzaguear entre los carros en un trancón?", opciones: ["Porque se gasta más gasolina", "Porque vas en los puntos ciegos: pueden cambiar de carril o abrir una puerta sin verte", "Porque es más lento", "No es riesgoso si voy despacio"], correcta: 1, retro: "Entre los carros nadie te espera: un cambio de carril o una puerta que se abre te deja sin espacio para frenar." }
  ],
  vehiculo: [
    { enunciado: "Empiezas a bostezar seguido y a parpadear lento mientras conduces. ¿Qué haces?", opciones: ["Subo el volumen de la música", "Abro la ventana y sigo", "Me detengo en un lugar seguro y descanso", "Tomo café y acelero para llegar antes"], correcta: 2, retro: "Son señales de fatiga. Nada la quita mientras conduces: solo el descanso." },
    { enunciado: "¿Cada cuánto debes revisar los espejos en la vía?", opciones: ["Solo al cambiar de carril", "Cada 5 a 8 segundos", "Cada minuto", "Solo en carretera"], correcta: 1, retro: "Revisarlos seguido te da una imagen completa de lo que pasa alrededor y evita sorpresas." },
    { enunciado: "Antes de cambiar de carril, además de mirar el espejo, debes:", opciones: ["Acelerar para ganar espacio", "Girar la cabeza para ver el punto ciego y poner la direccional", "Pitar", "Nada más"], correcta: 1, retro: "El espejo no muestra el punto ciego: una moto puede estar justo ahí." },
    { enunciado: "En vía seca, ¿qué distancia mínima debes dejar con el vehículo de adelante?", opciones: ["1 segundo", "2 a 3 segundos", "Medio metro", "La que permita el tráfico"], correcta: 1, retro: "2 a 3 segundos en seco y el doble con lluvia." }
  ]
};
