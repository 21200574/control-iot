// Página «Voz · IA» como asistente con nombre (estilo «Alexa»), sin tocar nada:
//   el micrófono queda escuchando → oye su nombre («Titán…») → toma la orden hasta que dejas de
//   hablar 2 s → la IA la interpreta → se valida contra el catálogo real → se ejecuta (pulso + DETENER)
//   → responde en voz alta → vuelve a esperar su nombre.
// «Alto» / «detente» detiene al instante sin decir el nombre y sin IA.
// Reutiliza la sesión, el catálogo, el envío REST y el WebSocket de la página sensorial (compartido.js).
import { CONFIG, ACCION_CODIGO } from '../config.js?v=20';
import { bus, contexto } from '../compartido.js?v=20';
import { crearGrabadora, crearEscuchaContinua, disponibilidadAudio } from './audio-manager.js?v=20';
import { crearClienteIA } from './ai-client.js?v=20';
import { crearControladorVoz, ESTADOS_VOZ, normalizarCodigo } from './voice-controller.js?v=20';
import {
  crearDespertador, crearReconocedorNavegador, reconocimientoDisponible,
  buscarNombre, esParada, normalizarTexto, ESTADOS_DESP,
} from './despertador.js?v=20';
import { chip, log } from '../ui.js?v=20';
import { gemelo } from '../gemelo.js?v=20';

const $ = id => document.getElementById(id);
const IA = CONFIG.IA;
let modo = 'local';
let ultimaSolicitud = null;

// «nombre»: reconocimiento de voz del navegador detecta el nombre (Chrome, Edge, Safari, Android).
// «audio»: navegadores sin reconocimiento (Firefox): cada frase va como audio a la IA y solo se
//          obedece si empieza con el nombre.
const MODO_OIDO = reconocimientoDisponible() ? 'nombre' : 'audio';

// ---------------------------------------------------------------- preferencias (se recuerdan)
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const leer = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
let asistentePref = leer('voz.asistente', '1') === '1';      // el usuario no lo ha pausado
let activo = false;                                           // micrófono escuchando ahora
let esperandoToque = false;

function nombreActual() {
  const n = $('voz-nombre').value.trim();
  return normalizarTexto(n).replace(/\s/g, '').length >= 4 ? n : IA.NOMBRE;
}
const nombreBonito = () => nombreActual().replace(/^\p{L}/u, c => c.toUpperCase());

// ---------------------------------------------------------------- catálogo real
const norm = s => normalizarCodigo(s);
function permitidos() {
  const ids = contexto.catalogo?.ids ?? {};
  return new Set(Object.values(ids).map(v => norm(v.nombre)).filter(c => c !== 'DEMO'));
}
function claveDe(codigo) {
  const ids = contexto.catalogo?.ids ?? {};
  return Object.entries(ids).filter(([, v]) => norm(v.nombre) === codigo).map(([k]) => k)[0] ?? null;
}
const idDe = clave => contexto.catalogo?.ids?.[clave]?.id_comando ?? null;
const accionDe = codigo => ACCION_CODIGO[codigo] ?? codigo;

// ---------------------------------------------------------------- textos
const burbuja = t => { $('voz-burbuja').textContent = t; };
const textoEspera = () => `Di «${nombreBonito()}» y tu orden. Ej.: «${nombreBonito()}, avanza un poco».`;
function pintarTextos() {
  const n = nombreBonito();
  for (const el of document.querySelectorAll('[data-nombre-asistente]')) el.textContent = n;
  $('voz-privacidad').textContent = MODO_OIDO === 'nombre'
    ? `🔒 Mientras el asistente escucha, el reconocimiento de voz del navegador procesa lo que se dice cerca para detectar «${n}» (en Chrome ese servicio es de Google). Solo la orden que sigue al nombre se envía a la IA elegida; no se guarda audio. Páusalo con el botón redondo si hay otras personas.`
    : `🔒 Este navegador no tiene reconocimiento de voz: cada frase se envía como audio a la IA elegida y solo se obedece si empieza con «${n}». No se guarda audio. Para un uso más privado y con menos consumo usa Chrome o Edge.`;
  if (activo && desp.estado() === ESTADOS_DESP.DORMIDO) burbuja(textoEspera());
}

// ---------------------------------------------------------------- voz de la app (respuestas habladas)
let hablando = false;
function pausarOidos() { if (MODO_OIDO === 'nombre') reconocedor?.pausar(); else escucha.pausar(); }
function reanudarOidos() {
  if (!activo || hablando) return;
  if (MODO_OIDO === 'nombre') reconocedor?.reanudar(); else reanudarSiToca();
}
function decir(texto, despues = () => {}) {
  burbuja(texto);
  const puede = $('sw-voz-hablar').checked && 'speechSynthesis' in window;
  if (!puede) { setTimeout(despues, 150); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-MX'; u.rate = 1.08;
  const voces = speechSynthesis.getVoices();
  const voz = voces.find(v => v.lang?.startsWith('es-MX')) ?? voces.find(v => v.lang?.startsWith('es'));
  if (voz) u.voice = voz;
  hablando = true; pausarOidos();                  // no escucharse a sí misma
  let listo = false;
  const fin = () => { if (listo) return; listo = true; hablando = false; reanudarOidos(); setTimeout(despues, 200); };
  u.onend = fin; u.onerror = fin;
  setTimeout(fin, Math.min(9000, 1800 + texto.length * 90));   // por si el navegador nunca avisa el final
  speechSynthesis.speak(u);
}

// Tras cada orden se vuelve a esperar el nombre.
function volverAEsperar() {
  if (!activo) return;
  if (MODO_OIDO === 'nombre') { desp.dormir(); burbuja(textoEspera()); }
  else { burbuja(textoEspera()); reanudarSiToca(); }
}

// ---------------------------------------------------------------- controlador de la orden
const controlador = crearControladorVoz({
  config: { permitidos, durMin: IA.DUR_MIN, durMax: IA.DUR_MAX, vigenciaMs: IA.VIGENCIA_MS },
  enviar: clave => (contexto.enviar ? contexto.enviar(clave) : Promise.reject(new Error('Sin sesión o catálogo'))),
  claveDe,
  onEstado: ({ estado, propuesta, activo: mov }) => {
    const e = $('voz-estado'); e.dataset.estado = estado; e.textContent = estado;
    $('voz-confirmar').disabled = estado !== ESTADOS_VOZ.PROPUESTA;
    $('voz-cancelar').disabled = ![ESTADOS_VOZ.GRABANDO, ESTADOS_VOZ.PROPUESTA, ESTADOS_VOZ.INTERPRETANDO].includes(estado);
    $('voz-grabar').disabled = activo || ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-finalizar').disabled = activo || estado !== ESTADOS_VOZ.GRABANDO;
    $('voz-texto-enviar').disabled = ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-rearme').hidden = estado !== ESTADOS_VOZ.ERROR;
    $('voz-activo').textContent = mov ? accionDe(norm(contexto.catalogo?.ids?.[mov]?.nombre ?? mov)) : '—';
    document.body.dataset.voz = estado;
    mostrarPropuesta(propuesta);
    if (estado === ESTADOS_VOZ.DESARMADO && MODO_OIDO === 'audio') reanudarSiToca();
  },
  onEvento: ev => {
    const n = ev.clave ? `${contexto.catalogo?.ids?.[ev.clave]?.nombre ?? ev.clave}` : '';
    switch (ev.tipo) {
      case 'simulado': gemelo.local(ev.clave, 'voz'); $('voz-http').textContent = '— (modo local: no se envió)'; $('voz-http').dataset.ok = ''; log(`VOZ LOCAL: ${n}${ev.motivo ? ` · ${ev.motivo}` : ''}`); break;
      case 'solicitado':
        ultimaSolicitud = { id_comando: idDe(ev.clave) };
        $('voz-http').textContent = `esperando respuesta (${n})…`; $('voz-http').dataset.ok = ''; $('voz-wss').textContent = 'esperando evento WSS…'; $('voz-wss').dataset.ok = '';
        log(`VOZ SOLICITUD ${n}${ev.motivo ? ` · ${ev.motivo}` : ''}`); break;
      case 'aceptado': $('voz-http').textContent = `HTTP aceptado (${n})`; $('voz-http').dataset.ok = 'true'; log(`VOZ HTTP aceptado: ${n}`, 'ok'); break;
      case 'error': $('voz-http').textContent = `Error: ${ev.error}`; $('voz-http').dataset.ok = 'false'; log(`VOZ HTTP error (${n}): ${ev.error}`, 'mal'); break;
      case 'rechazo':
        $('voz-transcripcion').textContent = ev.transcripcion || '—';
        $('voz-rechazo').textContent = `No se ejecutó: ${ev.motivo}.`; $('voz-rechazo').hidden = false;
        log(`VOZ rechazo: ${ev.motivo}`, 'aviso'); break;
      case 'cancelado': log(`VOZ cancelado: ${ev.motivo}`, 'aviso'); break;
      case 'falla': log(`VOZ ERROR: ${ev.motivo}. Rearma manualmente.`, 'mal'); break;
      case 'ignorado': log(`VOZ ignorado: ${ev.motivo}`, 'aviso'); break;
    }
  },
});

function mostrarPropuesta(p) {
  const caja = $('voz-propuesta');
  if (!p) { caja.hidden = true; return; }
  caja.hidden = false; $('voz-rechazo').hidden = true;
  $('voz-transcripcion').textContent = p.transcripcion || '—';
  $('voz-codigo').textContent = p.codigo;
  $('voz-id').textContent = idDe(p.clave) ?? '—';
  $('voz-accion').textContent = accionDe(p.codigo);
  $('voz-duracion').textContent = p.duracion_ms ? `${p.duracion_ms} ms` : 'una vez (sin pulso)';
}

// ---------------------------------------------------------------- IA
const cliente = crearClienteIA({
  base: IA.BASE, ruta: IA.RUTA, rutaConfirmar: IA.RUTA_CONFIRMAR, rutaSalud: IA.SALUD,
  timeoutMs: IA.TIMEOUT_MS, token: () => contexto.token(),
});

function errorIA(e) {
  $('voz-latencia').textContent = '—';
  const msg = { cuota: 'Cuota gratuita o límite agotado (429). No se activa ningún pago; espera o cambia de proveedor.', timeout: 'La IA tardó demasiado (timeout).', json: 'La IA devolvió un JSON inválido.', auth: 'La sesión no es válida para el servicio de IA.' }[e.tipo] ?? e.message;
  const detalle = `${msg}${e.message && !msg.includes(e.message) ? ` (${e.message})` : ''}`;
  if (e.tipo === 'cuota' || e.tipo === 'auth') {
    // Problemas que no se arreglan solos: se bloquea hasta rearmar a mano (seguridad).
    chip('p-ia', 'mal', e.tipo === 'cuota' ? 'Cuota agotada' : 'Sin sesión');
    controlador.fallar(detalle);
    decir(e.tipo === 'cuota' ? 'Se agotó la cuota gratuita de la inteligencia artificial. Pulsa Rearmar cuando quieras seguir.' : 'Tu sesión no es válida. Vuelve a iniciar sesión.', volverAEsperar);
    return;
  }
  // Fallos momentáneos (red, tiempo, JSON): se descarta la orden y se sigue escuchando.
  chip('p-ia', 'aviso', 'Falló una consulta');
  log(`IA: ${detalle}`, 'mal');
  controlador.cancelar(detalle);
  decir('No pude consultar a la inteligencia artificial. Repite la orden.', volverAEsperar);
}

function listoParaIA() {
  if (!contexto.token()) return 'Primero inicia sesión.';
  if (!contexto.catalogo) return 'Aún no se carga el catálogo de comandos.';
  if (controlador.obtener().estado === ESTADOS_VOZ.ERROR) return 'Estoy en error. Pulsa Rearmar para continuar.';
  return '';
}

const pausa = ms => new Promise(r => setTimeout(r, ms));
async function esperarLibre() {        // si aún termina el pulso anterior (≤ 1 s), espera
  for (let i = 0; i < 30 && controlador.obtener().estado === ESTADOS_VOZ.CONFIRMADO; i++) await pausa(100);
}

// entrada: { texto } o { audio }. opciones.requiereNombre: en modo audio, solo se obedece si la
// transcripción trae el nombre del asistente.
async function interpretar(entrada, { requiereNombre = false } = {}) {
  const falta = listoParaIA();
  if (falta) { controlador.cancelar(falta); decir(falta, volverAEsperar); return; }
  await esperarLibre();
  if (controlador.obtener().estado === ESTADOS_VOZ.PROPUESTA) controlador.cancelar('nueva orden');
  const g = controlador.interpretando();
  if (!g) { volverAEsperar(); return; }
  burbuja('Pensando…');
  $('voz-rechazo').hidden = true; $('voz-latencia').textContent = '…';
  const proveedor = $('voz-proveedor').value;
  try {
    const { propuesta, latenciaMs } = await cliente.interpretar({ ...entrada, proveedor });
    $('voz-latencia').textContent = `${latenciaMs} ms (${proveedor})`;
    const oido = String(propuesta.transcripcion ?? '').trim();
    log(`IA (${proveedor}, ${latenciaMs} ms): «${oido.slice(0, 120)}» → ${propuesta.valido ? propuesta.codigo : 'rechazada'}`);

    if (requiereNombre) {
      if (esParada(oido)) { controlador.cancelar('parada por voz'); detenerYa('«alto» por voz'); decir('Detenido.', volverAEsperar); return; }
      if (buscarNombre(oido, [nombreActual()]) === null) {        // plática sin el nombre: se ignora en silencio
        controlador.cancelar(`sin el nombre «${nombreBonito()}»`); volverAEsperar(); return;
      }
    }

    const p = controlador.recibir(propuesta, g);
    if (!p) { decir('No entendí la orden. Repítela, por favor.', volverAEsperar); return; }
    await trasPropuesta(p);
  } catch (e) { errorIA(e); }
}

// Propuesta válida: se ejecuta directo (como Alexa) o, si está activado, se pregunta antes.
async function trasPropuesta(p) {
  const preguntar = $('sw-voz-confirmar').checked && p.codigo !== 'DETENER';
  if (!preguntar) { await ejecutar(); return; }
  log(`Propuesta: ${p.codigo} (${accionDe(p.codigo)}). Esperando «sí» o «no».`, 'ok');
  decir(`¿${accionDe(p.codigo)}? Di sí o no.`, () => {
    if (controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) { volverAEsperar(); return; }
    if (MODO_OIDO === 'nombre') { desp.esperarRespuesta(); burbuja('¿Sí o no?'); } else reanudarSiToca();
  });
}

async function ejecutar() {
  if (modo === 'real' && !condicionesReal()) { controlador.cancelar('envío real no disponible'); decir('El envío real no está disponible.', volverAEsperar); return; }
  const p = controlador.obtener().propuesta;
  const ok = await controlador.confirmar({ enviarReal: modo === 'real' });
  if (ok && p) decir(`${accionDe(p.codigo)}${modo === 'real' ? '' : ', en simulación'}.`, volverAEsperar);
  else volverAEsperar();
}

async function responder(respuesta, texto) {
  if (controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) { volverAEsperar(); return; }   // venció
  log(`Respuesta por voz: «${texto}» → ${respuesta}`);
  if (respuesta === 'si') { await ejecutar(); return; }
  if (respuesta === 'no') { controlador.cancelar('dijiste «no»'); decir('Cancelado.', volverAEsperar); return; }
  controlador.cancelar('nueva orden');
  if (texto) await interpretar({ texto: buscarNombre(texto, [nombreActual()]) ?? texto });   // otra frase = nueva orden
  else { decir('No oí respuesta. Cancelado.', volverAEsperar); }
}

// ---------------------------------------------------------------- modo «nombre» (reconocimiento del navegador)
const desp = crearDespertador({
  nombres: () => [nombreActual()],
  finOrdenMs: IA.FIN_ORDEN_MS, esperaOrdenMs: IA.ESPERA_ORDEN_MS, esperaRespuestaMs: IA.ESPERA_RESPUESTA_MS,
  onEstado: e => { document.body.dataset.escucha = e; pintarOrbe(); },
  onNombre: resto => { burbuja(resto ? `«${resto}»` : 'Te escucho…'); log(`Nombre detectado («${nombreBonito()}»).`); },
  onParcial: t => { if (t) burbuja(`«${t}»`); },
  onOrden: texto => { log(`Orden oída: «${texto}»`); $('voz-transcripcion').textContent = texto; interpretar({ texto }); },
  onSinOrden: () => volverAEsperar(),
  onParada: t => { log(`Parada por voz: «${t}»`, 'aviso'); detenerYa('«alto» por voz'); decir('Detenido.', volverAEsperar); },
  onRespuesta: (c, t) => responder(c, t),
});

let reconocedor = null;
if (MODO_OIDO === 'nombre') {
  reconocedor = crearReconocedorNavegador({
    idioma: 'es-MX',
    onResultados: lista => desp.alimentar(lista),
    onSesion: () => desp.nuevaSesion(),
    onError: (tipo, codigo) => {
      if (tipo === 'permiso') {
        activo = false; desp.apagar(); pintarOrbe();
        pedirToque('Toca cualquier parte de la página una vez para dar permiso al micrófono.');
        log(`Micrófono: permiso no concedido (${codigo}).`, 'aviso');
      } else if (tipo === 'red') { chip('p-ia', 'aviso', 'Reconocimiento sin red'); log('Reconocimiento de voz: sin conexión con el servicio del navegador. Reintentando…', 'aviso'); }
      else log(`Reconocimiento de voz: ${codigo}. Reintentando…`, 'aviso');
    },
  });
}

// ---------------------------------------------------------------- modo «audio» (navegadores sin reconocimiento)
const lienzo = $('voz-onda'), ctx = lienzo.getContext('2d');
function dibujarOnda(datos, rms, ms) {
  const w = lienzo.width = lienzo.clientWidth * devicePixelRatio, h = lienzo.height = lienzo.clientHeight * devicePixelRatio;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 2 * devicePixelRatio;
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--plasma').trim() || '#3de3ff';
  ctx.beginPath();
  for (let i = 0; i < datos.length; i++) {
    const x = (i / (datos.length - 1)) * w, y = (datos[i] / 255) * h;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
  $('voz-tiempo').textContent = ms ? `${(ms / 1000).toFixed(1)} / ${IA.MAX_MS / 1000} s` : '';
}
function limpiarOnda() { ctx.clearRect(0, 0, lienzo.width, lienzo.height); $('voz-tiempo').textContent = ''; }

function reanudarSiToca() {
  if (MODO_OIDO !== 'audio') return;
  const e = controlador.obtener().estado;
  if (activo && !hablando && [ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(e)) escucha.reanudar();
}

const escucha = crearEscuchaContinua({
  maxMs: IA.MAX_MS, silencioMs: IA.SILENCIO_MS,
  onNivel: dibujarOnda,
  onEstado: e => { if (MODO_OIDO === 'audio') { document.body.dataset.escucha = e === 'oyendo' ? 'atento' : e === 'escuchando' ? 'dormido' : e; pintarOrbe(); } },
  onSegmento: async r => {
    const e = controlador.obtener().estado;
    escucha.pausar();
    if (e === ESTADOS_VOZ.PROPUESTA) {           // esperando «sí» / «no»
      try {
        const { propuesta: x } = await cliente.confirmar({ audio: r, proveedor: $('voz-proveedor').value });
        await responder(x.respuesta, String(x.transcripcion ?? '').trim());
      } catch (err) { errorIA(err); }
    } else if (e === ESTADOS_VOZ.DESARMADO) interpretar({ audio: r }, { requiereNombre: true });
    else reanudarSiToca();
  },
});

// ---------------------------------------------------------------- encender / pausar el asistente
function pintarOrbe() {
  const b = $('voz-escucha');
  b.setAttribute('aria-pressed', String(activo));
  const e = document.body.dataset.escucha;
  $('voz-escucha-txt').textContent = !activo ? (asistentePref ? 'Iniciando…' : 'En pausa · toca para activar')
    : e === ESTADOS_DESP.ATENTO ? 'Te escucho…' : e === ESTADOS_DESP.RESPUESTA ? '¿Sí o no?' : e === ESTADOS_DESP.OCUPADO ? 'Pensando…'
      : e === 'calibrando' ? 'Calibrando…' : `Di «${nombreBonito()}»`;
}

function pedirToque(texto) {
  burbuja(texto);
  if (esperandoToque) return;
  esperandoToque = true;
  const alTocar = () => {
    esperandoToque = false;
    document.removeEventListener('pointerdown', alTocar, true); document.removeEventListener('keydown', alTocar, true);
    if (asistentePref) encenderEscucha();
  };
  document.addEventListener('pointerdown', alTocar, true); document.addEventListener('keydown', alTocar, true);
}

async function encenderEscucha() {
  if (activo) return;
  const falta = listoParaIA();
  if (falta && !falta.startsWith('Estoy en error')) { burbuja(`${falta} El asistente empezará a escuchar solo.`); return; }
  if (MODO_OIDO === 'nombre') {
    activo = true;
    desp.encender(); reconocedor.iniciar();
    burbuja(textoEspera()); pintarOrbe();
    log(`Asistente escuchando. Di «${nombreBonito()}» y tu orden.`, 'ok');
    return;
  }
  const problema = disponibilidadAudio();
  if (problema) { log(`Micrófono: ${problema} Usa la entrada de texto de prueba.`, 'aviso'); $('voz-texto-panel').open = true; return; }
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) { pedirToque('Toca cualquier parte de la página una vez para activar el micrófono.'); return; }
  try {
    await escucha.iniciar();
    activo = true; burbuja(textoEspera()); pintarOrbe();
    log(`Asistente escuchando (modo audio). Di «${nombreBonito()}» y tu orden.`, 'ok');
  } catch (e) {
    log(`Micrófono: ${e.message}`, 'mal');
    if (/denegado/.test(e.message)) pedirToque('Permite el micrófono (icono del candado en la barra de direcciones) y toca la página.');
  }
}

function apagarEscucha(motivo) {
  if (!activo) return;
  activo = false;
  if (MODO_OIDO === 'nombre') { reconocedor.detener(); desp.apagar(); } else { escucha.detener(); limpiarOnda(); }
  pintarOrbe();
  burbuja(asistentePref ? 'Asistente detenido.' : 'Asistente en pausa. Toca el botón redondo para que vuelva a escuchar.');
  if (motivo) log(`Asistente apagado: ${motivo}.`, 'aviso');
}

// Arranque automático: sin tocar nada, en cuanto estás en «Voz · IA» con sesión y catálogo.
function asegurarAsistente() {
  if (!asistentePref || activo || esperandoToque || contexto.pagina !== 'ia' || document.hidden) return;
  encenderEscucha();
}

$('voz-escucha').addEventListener('click', () => {
  asistentePref = !activo;
  guardar('voz.asistente', asistentePref ? '1' : '0');
  if (activo) apagarEscucha('pausado por el usuario'); else encenderEscucha();
});

// ---------------------------------------------------------------- modo manual (Grabar / Finalizar)
const grabadora = crearGrabadora({ maxMs: IA.MAX_MS, onNivel: dibujarOnda, onAutoFin: r => terminarManual(r) });
function terminarManual(r) {
  limpiarOnda();
  if (r.silencio || r.duracionMs < 300 || r.blob.size < 1000) { controlador.cancelar('silencio o audio incompleto'); burbuja('No se detectó voz.'); return; }
  interpretar({ audio: r });
}
$('voz-grabar').addEventListener('click', async () => {
  if (activo) return;
  const problema = disponibilidadAudio();
  if (problema) { log(`Micrófono: ${problema}`, 'aviso'); $('voz-texto-panel').open = true; return; }
  if (!controlador.grabar()) return;
  try { await grabadora.iniciar(); burbuja('Grabando… pulsa Finalizar al terminar (máximo 8 s).'); $('voz-finalizar').disabled = false; }
  catch (e) { controlador.cancelar('micrófono no disponible'); log(`Micrófono: ${e.message}`, 'mal'); }
});
$('voz-finalizar').addEventListener('click', async () => { try { terminarManual(await grabadora.finalizar()); } catch (e) { log(e.message, 'aviso'); } });

// ---------------------------------------------------------------- botones
$('voz-cancelar').addEventListener('click', () => { grabadora.cancelar(); controlador.cancelar('cancelado por el usuario'); decir('Cancelado.', volverAEsperar); });
$('voz-confirmar').addEventListener('click', () => ejecutar());
$('voz-texto-form').addEventListener('submit', e => {
  e.preventDefault();
  const texto = $('voz-texto').value.trim();
  if (!texto) return;
  log(`Texto de prueba (sin micrófono): «${texto}»`);
  if (esParada(texto)) { detenerYa('«alto» escrito'); return; }
  interpretar({ texto: buscarNombre(texto, [nombreActual()]) ?? texto });
});

function detenerYa(motivo = 'botón DETENER (directo, sin IA)') {
  grabadora.cancelar();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (hablando) { hablando = false; reanudarOidos(); }
  controlador.detener(motivo, { enviarReal: modo === 'real' && Boolean(contexto.enviar) });
  burbuja('Detenido.');
}
$('voz-detener').addEventListener('click', () => { detenerYa(); setTimeout(volverAEsperar, 600); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contexto.pagina === 'ia') { detenerYa(); setTimeout(volverAEsperar, 600); } });
$('voz-rearme').addEventListener('click', () => {
  controlador.reiniciar(); forzarLocal('rearme'); log('VOZ: rearmado manual. Estado DESARMADO.', 'aviso');
  if (activo) volverAEsperar(); else asegurarAsistente();
});

// ---------------------------------------------------------------- nombre y opciones
$('voz-nombre').value = leer('voz.nombre', IA.NOMBRE);
$('voz-nombre').addEventListener('change', () => {
  const v = $('voz-nombre').value.trim();
  if (normalizarTexto(v).replace(/\s/g, '').length < 4) { $('voz-nombre').value = IA.NOMBRE; log('El nombre debe tener al menos 4 letras. Se dejó el predeterminado.', 'aviso'); }
  guardar('voz.nombre', $('voz-nombre').value.trim());
  pintarTextos(); pintarOrbe();
  log(`Nombre del asistente: «${nombreBonito()}».`, 'ok');
});
$('sw-voz-confirmar').checked = leer('voz.confirmar', '0') === '1';
$('sw-voz-confirmar').addEventListener('change', e => guardar('voz.confirmar', e.target.checked ? '1' : '0'));
$('sw-voz-hablar').checked = leer('voz.hablar', '1') === '1';
$('sw-voz-hablar').addEventListener('change', e => guardar('voz.hablar', e.target.checked ? '1' : '0'));

// ---------------------------------------------------------------- modo local / envío real
function condicionesReal() {
  return Boolean(contexto.token()) && contexto.wsEstado === 'en_linea' && contexto.apiOk
    && Boolean(contexto.catalogo) && !contexto.catalogo.faltan.includes('detener');
}
function pintarModo() {
  gemelo.real(modo === 'real');
  for (const b of document.querySelectorAll('button[data-voz-modo]')) b.setAttribute('aria-pressed', String(b.dataset.vozModo === modo));
  document.body.dataset.vozModo = modo;
}
function forzarLocal(motivo) { if (modo === 'real') { modo = 'local'; pintarModo(); log(`Voz: volvió a modo local (${motivo}).`, 'aviso'); } }
for (const b of document.querySelectorAll('button[data-voz-modo]')) b.addEventListener('click', () => {
  const nuevo = b.dataset.vozModo;
  if (nuevo === modo) return;
  if (nuevo === 'real') {
    const falta = !contexto.token() ? 'Inicia sesión.' : contexto.wsEstado !== 'en_linea' ? 'El WebSocket no está en línea.'
      : !contexto.apiOk ? 'El servidor no responde.' : !contexto.catalogo || contexto.catalogo.faltan.includes('detener') ? 'El catálogo no tiene DETENER.' : '';
    if (falta) return log(`No se habilitó el envío real por voz: ${falta}`, 'aviso');
  }
  grabadora.cancelar();
  controlador.cancelar('cambio de modo');
  modo = nuevo; pintarModo();
  log(modo === 'real' ? `Voz: ENVÍO REAL habilitado. Las órdenes que des con «${nombreBonito()}» moverán la excavadora (pulso corto y DETENER).` : 'Voz: modo local (simula).', 'aviso');
});

// ---------------------------------------------------------------- eventos compartidos y seguridad
const enMovimientoReal = () => modo === 'real' && controlador.obtener().estado === ESTADOS_VOZ.CONFIRMADO;
function pararTodo(motivo) {
  grabadora.cancelar(); apagarEscucha(motivo);
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  hablando = false; controlador.cancelar(motivo);
}
bus.on('pagina', pagina => {
  if (pagina !== 'ia') { pararTodo('cambio de página'); forzarLocal('cambio de página'); }
  else setTimeout(asegurarAsistente, 300);
});
bus.on('ws-estado', e => {
  if (e !== 'en_linea') {
    if (enMovimientoReal() || (controlador.obtener().estado === ESTADOS_VOZ.PROPUESTA && modo === 'real')) controlador.fallar('WebSocket no disponible');
    forzarLocal('WSS no disponible');
  }
});
bus.on('sesion', usuario => {
  if (!usuario) { pararTodo('sesión cerrada'); forzarLocal('sesión cerrada'); }
  else { saludIA(); setTimeout(asegurarAsistente, 800); }
});
bus.on('ws-evento', m => {
  if (m.tipo === 'estado_inicial' || (m.id_vehiculo ?? CONFIG.VEHICLE_ID) !== CONFIG.VEHICLE_ID) return;
  let t = `${m.tipo}${m.id_comando != null ? ` · id_comando ${m.id_comando}` : ''}${m.fecha_hora ? ` · ${m.fecha_hora}` : ''}`;
  let coincide;
  if (m.tipo === 'movimiento_manual' && ultimaSolicitud?.id_comando != null) {
    coincide = m.id_comando === ultimaSolicitud.id_comando;
    t += coincide ? ' · coincide con la solicitud' : ` · DISCREPANCIA (se pidió ${ultimaSolicitud.id_comando})`;
  }
  $('voz-wss').textContent = `${t} — evento de comando, no confirmación del dispositivo`;
  $('voz-wss').dataset.ok = coincide === undefined ? '' : String(coincide);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pararTodo('pantalla oculta');
  else setTimeout(asegurarAsistente, 400);
});
window.addEventListener('offline', () => { if (enMovimientoReal()) controlador.fallar('pérdida de red'); forzarLocal('sin red'); });

// ---------------------------------------------------------------- salud de la IA
async function saludIA() {
  try {
    const s = await cliente.salud();
    const activos = Object.entries(s.proveedores ?? {}).filter(([k, v]) => v && k !== 'reglas').map(([k]) => k);
    chip('p-ia', activos.length ? 'ok' : 'aviso', activos.length ? `Lista (${activos.join(', ')})` : 'Sin claves');
    const sel = $('voz-proveedor');
    for (const op of sel.options) op.disabled = s.proveedores?.[op.value] === false;
    if (sel.selectedOptions[0]?.disabled) { const libre = [...sel.options].find(o => !o.disabled); if (libre) sel.value = libre.value; }
  } catch { chip('p-ia', 'mal', 'No disponible'); }
}

// ---------------------------------------------------------------- arranque
const selector = $('voz-proveedor');
for (const p of IA.PROVEEDORES) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.nombre; selector.append(o); }
selector.value = leer('voz.proveedor', selector.value);
selector.addEventListener('change', () => guardar('voz.proveedor', selector.value));
document.body.dataset.oido = MODO_OIDO;
pintarModo(); limpiarOnda(); pintarTextos(); pintarOrbe();
controlador.reiniciar();
chip('p-ia', 'inactivo', 'Comprobando…');
saludIA(); setInterval(saludIA, IA.SALUD_CADA_MS);
setInterval(asegurarAsistente, 1500);           // reintenta solo (p. ej. cuando termina de cargar el catálogo)
if ('speechSynthesis' in window) speechSynthesis.getVoices();      // precarga de voces
if (MODO_OIDO === 'audio') log('Voz: este navegador no tiene reconocimiento de voz; se usa el modo audio (más consumo de IA). Recomendado: Chrome o Edge.', 'aviso');
if (MODO_OIDO === 'nombre' && !window.isSecureContext) log('Voz: el micrófono exige HTTPS (o localhost).', 'aviso');
