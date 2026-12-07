// Palabra de activación (estilo «Alexa»): el asistente escucha siempre, pero solo atiende
// cuando oye su nombre. Lo que digas después del nombre es la orden; cuando dejas de hablar
// FIN_ORDEN_MS (2 s), la orden se da por terminada y se entrega a la IA.
//
// La lógica no depende del navegador: recibe los resultados del reconocedor como una lista
// [{ texto, final }] (los de la sesión actual) para poder probarla con node --test.
// crearReconocedorNavegador() adapta webkitSpeechRecognition / SpeechRecognition a esa forma.

export const ESTADOS_DESP = Object.freeze({
  APAGADO: 'apagado',       // micrófono cerrado
  DORMIDO: 'dormido',       // escuchando, esperando el nombre
  ATENTO: 'atento',         // oyó el nombre: está tomando la orden
  RESPUESTA: 'respuesta',   // esperando «sí» o «no» (solo si se pide confirmación)
  OCUPADO: 'ocupado',       // la app está pensando o hablando: no se toma nada
});

// minúsculas, sin acentos ni signos
export function normalizarTexto(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function distancia(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const act = [i];
    for (let j = 1; j <= n; j++) act[j] = Math.min(prev[j] + 1, act[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = act;
  }
  return prev[n];
}

// Busca el nombre (una o varias palabras) en el texto. Tolera un error de una letra en palabras
// de 5 o más letras («titan» / «tita n» no, «titam» sí). Devuelve el texto que sigue al nombre,
// o null si no aparece.
export function buscarNombre(texto, nombres) {
  const palabras = normalizarTexto(texto).split(' ').filter(Boolean);
  for (const nombre of nombres) {
    const pn = normalizarTexto(nombre).split(' ').filter(Boolean);
    if (!pn.length) continue;
    for (let i = 0; i + pn.length <= palabras.length; i++) {
      const ok = pn.every((p, k) => {
        const w = palabras[i + k];
        return w === p || (p.length >= 5 && w.length >= 4 && distancia(w, p) <= 1);
      });
      if (ok) return palabras.slice(i + pn.length).join(' ');
    }
  }
  return null;
}

// «Alto» de emergencia: funciona SIN decir el nombre. «para» solo cuenta si va casi sola
// («para», «para ya»), porque también se usa en frases como «gira para la izquierda».
const PARADA_FUERTE = /\b(alto|detente|detenete|detenerse|deten|stop|frena|frenar)\b/;
const PARADA_CORTA = /^(para|parale|parate|ya para|para ya|ya)$/;
export function esParada(texto) {
  const t = normalizarTexto(texto);
  if (!t) return false;
  if (/\bno\s+(te\s+)?(detengas|pares|frenes)\b/.test(t)) return false;
  return PARADA_FUERTE.test(t) || PARADA_CORTA.test(t);
}

// «sí» / «no» / otro (mismas reglas que el backend, en el navegador).
const SI = /^(si|sip|claro|confirmo|confirma|confirmado|dale|hazlo|adelante|ok|okay|de acuerdo|correcto|afirmativo|va|ejecuta)\b/;
const NO = /^(no|nop|cancela|cancelar|cancelado|olvidalo|mejor no|negativo|detente|alto|espera)\b/;
export function clasificarRespuesta(texto) {
  const t = normalizarTexto(texto);
  if (!t || t.split(' ').length > 6) return 'otro';
  if (NO.test(t)) return 'no';
  if (SI.test(t)) return 'si';
  return 'otro';
}

export function crearDespertador({
  nombres = () => ['titan'],
  finOrdenMs = 2000,           // silencio que termina la orden
  esperaOrdenMs = 6000,        // si solo dijiste el nombre, cuánto espera la orden
  esperaRespuestaMs = 8000,    // cuánto espera el «sí» / «no»
  onEstado = () => {},
  onNombre = () => {},         // oyó el nombre (con o sin orden)
  onOrden = () => {},          // orden completa (texto sin el nombre)
  onSinOrden = () => {},       // dijo el nombre pero no dio orden
  onParada = () => {},         // «alto» / «detente» (sin nombre)
  onRespuesta = () => {},      // 'si' | 'no' | 'otro', texto
  onParcial = () => {},        // texto que se va oyendo (para mostrarlo)
  programar = (fn, ms) => setTimeout(fn, ms),
  cancelar = id => clearTimeout(id),
} = {}) {
  let estado = ESTADOS_DESP.APAGADO;
  let inicio = -1;              // índice del resultado donde apareció el nombre / empezó la respuesta
  let previo = '';              // texto ya oído antes de que el reconocedor se reiniciara
  let actual = '';              // texto de la orden o respuesta en curso
  let timer = null;
  let paradasVistas = new Set();
  let revisadoHasta = 0;        // resultados finales ya revisados mientras dormía
  let ultimoLargo = 0;          // cuántos resultados tiene la sesión actual del reconocedor

  const fijar = e => { if (estado !== e) { estado = e; onEstado(e); } };
  const limpiarTimer = () => { if (timer !== null) { cancelar(timer); timer = null; } };
  const unir = (...partes) => partes.map(p => p.trim()).filter(Boolean).join(' ');

  function cerrarTurno() {
    timer = null;
    const texto = actual.trim();
    if (estado === ESTADOS_DESP.ATENTO) {
      fijar(ESTADOS_DESP.OCUPADO);
      if (texto) onOrden(texto); else onSinOrden();
    } else if (estado === ESTADOS_DESP.RESPUESTA) {
      fijar(ESTADOS_DESP.OCUPADO);
      onRespuesta(texto ? clasificarRespuesta(texto) : 'otro', texto);
    }
  }

  function rearmarTimer() {
    limpiarTimer();
    const espera = actual.trim() ? finOrdenMs : (estado === ESTADOS_DESP.RESPUESTA ? esperaRespuestaMs : esperaOrdenMs);
    timer = programar(cerrarTurno, espera);
  }

  // resultados: lista completa de la sesión actual del reconocedor [{ texto, final }]
  function alimentar(resultados) {
    ultimoLargo = resultados.length;
    if (estado === ESTADOS_DESP.APAGADO || estado === ESTADOS_DESP.OCUPADO) return;

    // 1) parada de emergencia, en cualquier estado activo y sin nombre
    for (let i = 0; i < resultados.length; i++) {
      const r = resultados[i];
      const clave = `${i}`;
      if (!paradasVistas.has(clave) && esParada(r.texto) && !(estado === ESTADOS_DESP.RESPUESTA && clasificarRespuesta(r.texto) === 'no')) {
        paradasVistas.add(clave);
        limpiarTimer(); actual = ''; previo = ''; inicio = -1;
        fijar(ESTADOS_DESP.OCUPADO);
        onParada(r.texto);
        return;
      }
    }

    if (estado === ESTADOS_DESP.DORMIDO) {
      for (let i = revisadoHasta; i < resultados.length; i++) {
        const resto = buscarNombre(resultados[i].texto, nombres());
        if (resto !== null) {
          inicio = i; previo = '';
          actual = unir(resto, ...resultados.slice(i + 1).map(r => r.texto));
          fijar(ESTADOS_DESP.ATENTO);
          onNombre(actual);
          onParcial(actual);
          rearmarTimer();
          return;
        }
        if (resultados[i].final) revisadoHasta = i + 1;
      }
      return;
    }

    // ATENTO o RESPUESTA: se acumula todo lo que se oye desde «inicio»
    if (estado === ESTADOS_DESP.ATENTO) {
      const primero = resultados[inicio];
      const resto = primero ? (buscarNombre(primero.texto, nombres()) ?? normalizarTexto(primero.texto)) : '';
      actual = unir(previo, resto, ...resultados.slice(inicio + 1).map(r => r.texto));
    } else {
      actual = unir(previo, ...resultados.slice(Math.max(inicio, 0)).map(r => r.texto));
    }
    onParcial(actual);
    rearmarTimer();
  }

  // El reconocedor del navegador se corta solo cada cierto tiempo y empieza una sesión nueva
  // (los índices vuelven a 0). Lo ya oído de la orden se conserva.
  function nuevaSesion() {
    paradasVistas = new Set(); revisadoHasta = 0; ultimoLargo = 0;
    if (estado === ESTADOS_DESP.ATENTO || estado === ESTADOS_DESP.RESPUESTA) { previo = actual; inicio = 0; }
    else { previo = ''; inicio = -1; }
  }

  // Lo que ya se oyó en esta sesión (la orden anterior) no se vuelve a revisar.
  function olvidarLoOido() {
    revisadoHasta = ultimoLargo;
    for (let i = 0; i < ultimoLargo; i++) paradasVistas.add(`${i}`);
  }

  function dormir() { limpiarTimer(); actual = ''; previo = ''; inicio = -1; olvidarLoOido(); fijar(ESTADOS_DESP.DORMIDO); }

  return {
    encender() { dormir(); },
    apagar() { limpiarTimer(); actual = ''; previo = ''; inicio = -1; fijar(ESTADOS_DESP.APAGADO); },
    dormir,                                   // volver a esperar el nombre
    ocupar() { limpiarTimer(); fijar(ESTADOS_DESP.OCUPADO); },
    esperarRespuesta() {                      // escuchar «sí»/«no» sin pedir el nombre
      limpiarTimer(); actual = ''; previo = ''; olvidarLoOido(); inicio = ultimoLargo; fijar(ESTADOS_DESP.RESPUESTA); rearmarTimer();
    },
    alimentar,
    nuevaSesion,
    estado: () => estado,
  };
}

// ---------------------------------------------------------------------------------------------
// Adaptador del reconocimiento de voz del navegador (Chrome, Edge, Safari, Chrome Android).
// Se reinicia solo cuando el navegador lo corta. pausar() lo detiene mientras la app habla,
// para que no se escuche a sí misma.
export function reconocimientoDisponible() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function crearReconocedorNavegador({ idioma = 'es-MX', onResultados = () => {}, onSesion = () => {}, onError = () => {}, onActivo = () => {} } = {}) {
  const Clase = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, quiere = false, pausado = false, corriendo = false, reintento = null, fallos = 0;

  function crear() {
    rec = new Clase();
    rec.lang = idioma; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onstart = () => { corriendo = true; fallos = 0; onSesion(); onActivo(true); };
    rec.onresult = e => {
      const lista = [];
      for (let i = 0; i < e.results.length; i++) lista.push({ texto: e.results[i][0]?.transcript ?? '', final: e.results[i].isFinal });
      onResultados(lista);
    };
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;           // normales: se reinicia
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { quiere = false; onError('permiso', e.error); return; }
      fallos++; onError(e.error === 'network' ? 'red' : 'otro', e.error);
    };
    rec.onend = () => {
      corriendo = false; onActivo(false);
      if (!quiere || pausado) return;
      clearTimeout(reintento);
      reintento = setTimeout(arrancar, Math.min(250 * 2 ** fallos, 8000));    // reintento con espera creciente
    };
  }

  function arrancar() {
    if (!quiere || pausado || corriendo) return;
    if (!rec) crear();
    try { rec.start(); } catch { /* ya estaba iniciado */ }
  }

  return {
    iniciar() { quiere = true; pausado = false; arrancar(); },
    detener() { quiere = false; pausado = false; clearTimeout(reintento); try { rec?.abort(); } catch { /* nada */ } },
    pausar() { pausado = true; clearTimeout(reintento); try { rec?.abort(); } catch { /* nada */ } },
    reanudar() { if (!quiere) return; pausado = false; arrancar(); },
    activo: () => quiere,
  };
}
