// Página «Gestos» dentro de Control Sensorial: la misma app de Control Gestual (práctica 5.1)
//   cámara → MediaPipe → motor de gestos → controlador → REST/WSS → interfaz.
// No abre otra sesión ni otro WebSocket: reutiliza la sesión, el catálogo, el envío REST y el WSS
// de Control IoT (compartido.js). La cámara solo se abre en esta página y se cierra al salir.
import { CONFIG, ETIQUETA } from './config-gestos.js?v=20';
import { crearCamara, compatible } from './camera.js?v=20';
import { crearRastreador, CONEXIONES } from './hand-tracker.js?v=20';
import { calibrar, clasificarMano } from './gesture-engine.js?v=20';
import { crearControlador, ESTADOS } from './command-controller.js?v=20';
import * as ui from './ui-gestos.js?v=20';
import { chip, log } from '../ui.js?v=20';
import { bus, contexto } from '../compartido.js?v=20';
import { resumirEvento } from '../eventos.js?v=20';
import { gemelo } from '../gemelo.js?v=20';
import { CONFIG as UNIDAD } from '../config.js?v=20';   // unidad elegida en Control IoT

// Las claves de Control Gestual se traducen a las del catálogo de Control Sensorial
// (mismos comandos reales; solo cambia el nombre interno).
const A_SENSORIAL = {
  brazo_arriba: 'pala_subir', brazo_abajo: 'pala_bajar',
  pala_abrir: 'cabina_derecha', pala_cerrar: 'cabina_izquierda',
};
const claveReal = clave => A_SENSORIAL[clave] ?? clave;

const $ = id => document.getElementById(id);
const video = $('g-video'), canvas = $('g-lienzo'), ctx = canvas.getContext('2d');

// Copia de trabajo: los umbrales se ajustan en la interfaz sin tocar config-gestos.js
const cfg = structuredClone(CONFIG);
cfg.GESTOS.espejo = cfg.ESPEJO;

const camara = crearCamara(video);
let rastreador = null, raf = 0, corriendo = false;
let calibrando = null;   // calibrando = { muestras: {izquierda:[],derecha:[]}, hasta }
const previo = { izquierda: null, derecha: null };
let ultimaSolicitud = null;
let fotogramas = 0, ultimaFps = performance.now();
const aqui = () => contexto.pagina === 'gestos';

// ---------------------------------------------------------------- controlador
const controlador = crearControlador({
  config: cfg,
  enviar: clave => (contexto.enviar ? contexto.enviar(claveReal(clave)) : Promise.reject(new Error('Sin sesión o catálogo'))),
  onEstado: ({ estado, activo, candidato, bloqueado }) => {
    if (aqui()) {
      if (estado === ESTADOS.ERROR) gemelo.falla('error del control de gestos');
      else gemelo.real(estado === ESTADOS.ARMADO || estado === ESTADOS.ENVIANDO);
    }
    ui.estadoControlador(estado, activo, candidato, bloqueado);
    $('g-rearme').hidden = estado !== ESTADOS.ERROR;
    if (estado === ESTADOS.ERROR || estado === ESTADOS.DESARMADO) ui.marcar('g-sw-envio', false);
    if (estado === ESTADOS.ERROR) ui.marcar('g-sw-local', false);
  },
  onComando: c => {
    const nombre = ETIQUETA[c.clave] ?? c.clave;
    if (c.tipo === 'simulado' && !['luz', 'silencio', 'demo'].includes(c.clave)) gemelo.local(claveReal(c.clave), 'gestos');
    if (c.tipo === 'simulado') { ui.comando(`${nombre} (simulado, modo local)`); ui.http('— (modo local: no se envió)'); log(`GESTOS LOCAL: ${nombre}${c.motivo ? ` · ${c.motivo}` : ''}`); }
    if (c.tipo === 'solicitado') {
      ultimaSolicitud = { clave: c.clave, id_comando: contexto.catalogo?.ids[claveReal(c.clave)]?.id_comando ?? null };
      ui.comando(`${nombre} (solicitado)`); ui.http('esperando respuesta…'); ui.evento('esperando evento WSS…');
      log(`GESTOS SOLICITUD ${nombre}${c.motivo ? ` · ${c.motivo}` : ''}`);
    }
    if (c.tipo === 'aceptado') { ui.http(`HTTP aceptado (${nombre})`, true); log(`Gestos · HTTP aceptado: ${nombre}`, 'ok'); }
    if (c.tipo === 'error') { ui.http(`Error: ${c.error}`, false); log(`Gestos · HTTP error (${nombre}): ${c.error}`, 'mal'); }
    if (c.tipo === 'ignorado') log(`Gestos · ignorado (${nombre}): ${c.motivo}`, 'aviso');
  },
  onAviso: m => log(`Gestos: ${m}`, m.startsWith('ERROR') ? 'mal' : 'aviso'),
});

const esEnvioReal = () => [ESTADOS.ARMADO, ESTADOS.ENVIANDO].includes(controlador.obtener().estado);

// ---------------------------------------------------------------- cámara y bucle
const aspecto = () => (video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3);

async function iniciarCamara() {
  const problema = compatible();
  if (problema) { ui.mensajeCamara(problema, true); chip('p-camara', 'mal', 'No compatible'); return; }
  ui.habilitar('g-iniciar', false);
  chip('p-camara', 'aviso', 'Iniciando…');
  ui.mensajeCamara('Cargando el modelo de manos y la cámara…');
  try {
    rastreador = await crearRastreador(cfg.MEDIAPIPE);
    const { ancho, alto } = await camara.iniciar();
    if (!aqui()) throw new Error('Cambiaste de página antes de que abriera la cámara.');
    ui.ajustarLienzo(canvas, ancho, alto);
    video.classList.toggle('espejo', cfg.ESPEJO);
    ui.mensajeCamara('');
    chip('p-camara', 'ok', 'Activa');
    ui.habilitar('g-cerrar', true); ui.habilitar('g-calibrar', true);
    log(`Gestos: cámara activa ${ancho}×${alto}. Modelo MediaPipe ${cfg.MEDIAPIPE.VERSION} cargado (2 manos).`, 'ok');
    if ($('g-sw-local').checked) controlador.iniciarLocal();
    corriendo = true;
    raf = requestAnimationFrame(bucle);
  } catch (e) {
    rastreador?.cerrar(); rastreador = null; camara.detener();
    ui.mensajeCamara(e.message, true);
    chip('p-camara', 'mal', 'Error');
    ui.habilitar('g-iniciar', true);
    log(`Gestos · cámara/modelo: ${e.message}`, 'mal');
  }
}

function cerrarCamara(motivo = 'cámara cerrada') {
  const estaba = corriendo;
  corriendo = false; cancelAnimationFrame(raf);
  controlador.desarmar(motivo);                           // STOP si había envío real
  camara.detener();
  rastreador?.cerrar(); rastreador = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  calibrando = null; terminarCalibracion();
  previo.izquierda = previo.derecha = null;
  ui.gesto('izquierda', '—'); ui.gesto('derecha', '—');
  $('g-fps').textContent = '';
  chip('p-camara', 'inactivo', 'Cerrada');
  ui.mensajeCamara('Cámara cerrada. Pulsa «Iniciar cámara».');
  ui.habilitar('g-iniciar', !compatible()); ui.habilitar('g-cerrar', false); ui.habilitar('g-calibrar', false);
  ui.marcar('g-sw-envio', false);
  if (estaba) log(`Gestos: cámara cerrada (${motivo}). Control desarmado.`, 'aviso');
}

// Etiqueta de MediaPipe → mano del usuario (ver INVERTIR_LATERALIDAD en config-gestos.js).
const manoDe = etiqueta => {
  const esLeft = String(etiqueta).toLowerCase() === 'left';
  return (cfg.INVERTIR_LATERALIDAD ? !esLeft : esLeft) ? 'izquierda' : 'derecha';
};

function bucle() {
  if (!corriendo) return;
  raf = requestAnimationFrame(bucle);
  const t = performance.now();
  let manos;
  try { manos = rastreador.detectar(video, t); }
  catch (e) { log(`Gestos · error de detección: ${e.message}`, 'mal'); controlador.fallar('error de detección'); return; }
  if (manos === null) return;                              // fotograma repetido: no se vuelve a inferir

  fotogramas++;
  if (t - ultimaFps >= 1000) { $('g-fps').textContent = `${fotogramas} FPS`; fotogramas = 0; ultimaFps = t; }

  const asig = { izquierda: [], derecha: [] };
  for (const m of manos) asig[manoDe(m.etiqueta)].push(m);

  const resultado = { izquierda: null, derecha: null };
  for (const lado of ['izquierda', 'derecha']) {
    const lista = asig[lado];
    if (lista.length === 0) { previo[lado] = null; continue; }
    if (lista.length > 1) {                                // dos manos con la misma etiqueta: lateralidad dudosa
      resultado[lado] = { mano: lado, gesto: 'ambiguo', ambiguo: true, motivo: 'lateralidad duplicada', medidas: null };
      previo[lado] = null; continue;
    }
    const r = clasificarMano(lista[0].landmarks, lado, cfg.GESTOS, null, previo[lado], aspecto());
    previo[lado] = r.gesto;
    resultado[lado] = r;
  }

  dibujar(manos);
  textoGestos(resultado);
  calibrarSiToca(asig, t);
  controlador.actualizar({ t, izquierda: resultado.izquierda, derecha: resultado.derecha });
}

const NOMBRE_GESTO = { uno: '1 dedo', dos: '2 dedos', tres: '3 dedos', abierta: 'mano abierta', puno: 'puño', ambiguo: 'no reconocido' };

function textoGestos(res) {
  for (const lado of ['izquierda', 'derecha']) {
    const r = res[lado];
    if (!r) { ui.gesto(lado, 'sin mano'); continue; }
    const cmd = cfg.GESTO_A_CLAVE[lado][r.gesto];
    const extra = r.motivo || (cmd ? `→ ${ETIQUETA[cmd]}` : 'reposo');
    ui.gesto(lado, NOMBRE_GESTO[r.gesto] ?? r.gesto, extra);
    ui.resaltarGuia(lado, r.gesto);
  }
}

// ---------------------------------------------------------------- dibujo (Canvas sin espejo; se espeja la x)
function dibujar(manos) {
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const X = x => (cfg.ESPEJO ? 1 - x : x) * w;
  for (const m of manos) {
    const lado = manoDe(m.etiqueta);
    const color = lado === 'izquierda' ? '#5eead4' : '#fbbf24';
    ctx.lineWidth = Math.max(2, w / 320); ctx.strokeStyle = color; ctx.beginPath();
    for (const [a, b] of CONEXIONES) {
      ctx.moveTo(X(m.landmarks[a].x), m.landmarks[a].y * h);
      ctx.lineTo(X(m.landmarks[b].x), m.landmarks[b].y * h);
    }
    ctx.stroke();
    ctx.fillStyle = color;
    for (const p of m.landmarks) { ctx.beginPath(); ctx.arc(X(p.x), p.y * h, Math.max(3, w / 190), 0, Math.PI * 2); ctx.fill(); }
    const px = X(m.landmarks[0].x), py = m.landmarks[0].y * h;
    const texto = `${lado === 'izquierda' ? 'Izquierda' : 'Derecha'} · confianza lat. ${(m.score * 100).toFixed(0)}%`;
    ctx.font = `600 ${Math.max(13, w / 45)}px system-ui, sans-serif`;
    const ancho = ctx.measureText(texto).width + 12;
    const bx = Math.min(Math.max(px - ancho / 2, 2), w - ancho - 2), by = Math.min(py + 14, h - 28);
    ctx.fillStyle = 'rgba(8,14,24,.85)'; ctx.fillRect(bx, by, ancho, 24);
    ctx.fillStyle = color; ctx.fillText(texto, bx + 6, by + 17);
  }
}

// ---------------------------------------------------------------- calibración (manos abiertas, dedos arriba)
function terminarCalibracion() {
  calibrando = null; $('g-calibrar').querySelector('span').textContent = 'Calibrar';
  if (corriendo) ui.habilitar('g-calibrar', true);
}

function calibrarSiToca(asig, t) {
  if (!calibrando) return;
  for (const lado of ['izquierda', 'derecha']) {
    if (asig[lado].length !== 1) continue;
    const c = calibrar(asig[lado][0].landmarks, cfg.GESTOS, aspecto());
    if (c) calibrando.muestras[lado].push(c);
  }
  const listos = ['izquierda', 'derecha'].filter(l => calibrando.muestras[l].length >= 15);
  if (listos.length < 2 && t <= calibrando.hasta) return;
  if (!listos.length) {
    log('Gestos: comprobación cancelada, no se vieron las manos.', 'aviso');
    return terminarCalibracion();
  }
  for (const lado of ['izquierda', 'derecha']) {
    const lista = calibrando.muestras[lado];
    if (lista.length < 15) { log(`Gestos · mano ${lado}: no se vio (revisa la lateralidad o la luz).`, 'aviso'); continue; }
    const cuatro = lista.filter(x => x.extendidos === 4).length / lista.length;
    if (cuatro >= 0.8) log(`Gestos · mano ${lado}: se ven los 4 dedos ✓ (${Math.round(cuatro * 100)}%).`, 'ok');
    else log(`Gestos · mano ${lado}: solo el ${Math.round(cuatro * 100)}% de las veces se ven los 4 dedos. Acerca la mano, mejora la luz o baja «Dedo levantado (°)».`, 'aviso');
  }
  terminarCalibracion();
}

$('g-calibrar').addEventListener('click', () => {
  calibrando = { muestras: { izquierda: [], derecha: [] }, hasta: performance.now() + 6000 };
  $('g-calibrar').querySelector('span').textContent = 'Comprobando…'; ui.habilitar('g-calibrar', false);
  log('Gestos · calibrar: muestra tus DOS manos abiertas, con los dedos separados, frente a la cámara (6 s máx.).');
});

// ---------------------------------------------------------------- WSS, sesión y página (compartidos)
bus.on('ws-estado', e => {
  if (e !== 'en_linea' && esEnvioReal()) controlador.fallar('WSS no disponible');
});

bus.on('ws-evento', m => {
  if (!aqui() || m.tipo === 'estado_inicial') return;
  const r = resumirEvento(m);
  if (r.id_vehiculo !== null && r.id_vehiculo !== UNIDAD.VEHICLE_ID) return;    // otro vehículo
  let texto = `${r.tipo}${r.id_comando !== null ? ` · id_comando ${r.id_comando}` : ''}${r.fecha_hora ? ` · ${r.fecha_hora}` : ''}`;
  let coincide;
  if (r.tipo === 'movimiento_manual' && ultimaSolicitud?.id_comando != null) {
    coincide = r.id_comando === ultimaSolicitud.id_comando;
    texto += coincide ? ' · coincide con la solicitud' : ` · DISCREPANCIA (se pidió ${ultimaSolicitud.id_comando})`;
  }
  ui.evento(`${texto} — evento de comando, no confirmación del dispositivo`, coincide);
});

bus.on('sesion', usuario => {
  if (!usuario) { controlador.desarmar('sesión cerrada'); ui.marcar('g-sw-envio', false); if (corriendo && $('g-sw-local').checked) controlador.iniciarLocal(); }
});

// Fuente de control exclusiva: al salir de Gestos se cierra la cámara (STOP si había envío real).
bus.on('pagina', (pagina, anterior) => {
  if (anterior === 'gestos' && pagina !== 'gestos') cerrarCamara('cambio de página');
});

// ---------------------------------------------------------------- interruptores y botones
$('g-iniciar').addEventListener('click', iniciarCamara);
$('g-cerrar').addEventListener('click', () => cerrarCamara());

$('g-sw-local').addEventListener('change', e => {
  if (e.target.checked) { if (corriendo) controlador.iniciarLocal(); log('Gestos · modo local: los gestos se simulan, no se envía nada.'); }
  else { controlador.desarmar('modo local apagado'); ui.marcar('g-sw-envio', false); }
});

$('g-sw-envio').addEventListener('change', e => {
  if (!e.target.checked) {
    controlador.desarmar('envío deshabilitado');
    if ($('g-sw-local').checked && corriendo) controlador.iniciarLocal();
    return log('Gestos: envío deshabilitado.', 'aviso');
  }
  const falta = !corriendo ? 'Inicia la cámara primero.'
    : !contexto.token() ? 'Inicia sesión primero.'
    : contexto.wsEstado !== 'en_linea' ? 'El WebSocket no está en línea.'
    : !contexto.apiOk ? 'La API no está disponible.'
    : !contexto.catalogo || contexto.catalogo.faltan.includes('detener') ? 'El catálogo no tiene DETENER.' : '';
  if (falta) { e.target.checked = false; return log(`Gestos: no se habilitó el envío. ${falta}`, 'aviso'); }
  controlador.armar();
  log('Gestos: ENVÍO HABILITADO (ARMADO). Las órdenes se envían al servidor.', 'aviso');
});

$('g-rearme').addEventListener('click', () => {
  controlador.reiniciar(); ui.marcar('g-sw-envio', false); ui.marcar('g-sw-local', false);
  log('Gestos · rearmado manual: estado DESARMADO. Elige modo local o habilita el envío.', 'aviso');
});

function detenerYa() {
  controlador.detener('botón DETENER');
  // Con el envío deshabilitado igualmente se intenta un STOP por REST (es inocuo y es lo seguro).
  if (!esEnvioReal() && contexto.enviar && contexto.catalogo?.ids.detener) {
    contexto.enviar('detener').then(() => log('Gestos: STOP enviado por REST (botón).', 'ok'), e => log(`Gestos: STOP no confirmado: ${e.message}`, 'mal'));
  }
}
$('g-detener').addEventListener('click', detenerYa);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && aqui()) detenerYa(); });

document.addEventListener('visibilitychange', () => { if (document.hidden && corriendo) { controlador.desarmar('página oculta'); ui.marcar('g-sw-envio', false); } });
window.addEventListener('offline', () => { if (esEnvioReal()) controlador.fallar('pérdida de red'); });
window.addEventListener('pagehide', () => { camara.detener(); });

// ---------------------------------------------------------------- ajustes de umbrales (en memoria)
const AJUSTES = [
  ['g-a-estable', cfg.CONTROL, 'estableMs'], ['g-a-perdida', cfg.CONTROL, 'perdidaMs'],
  ['g-a-factor', cfg.GESTOS, 'factorExtendido'], ['g-a-ext', cfg.GESTOS, 'anguloExtendido'],
];
for (const [id, obj, clave] of AJUSTES) {
  const el = $(id); el.value = obj[clave];
  el.addEventListener('change', () => {
    const v = Number(el.value);
    if (!Number.isFinite(v) || v < 0) { el.value = obj[clave]; return; }
    obj[clave] = v;
    log(`Gestos · ajuste ${clave} = ${v}`);
  });
}
$('g-sw-invertir').checked = cfg.INVERTIR_LATERALIDAD;
$('g-sw-invertir').addEventListener('change', e => { cfg.INVERTIR_LATERALIDAD = e.target.checked; log(`Gestos · lateralidad invertida: ${e.target.checked ? 'sí' : 'no'}`); });

// ---------------------------------------------------------------- arranque
ui.leyenda([
  ['uno', '1 dedo', 'AVANZAR', 'SUBIR_BRAZO'],
  ['dos', '2 dedos', 'RETROCEDER', 'BAJAR_BRAZO'],
  ['tres', '3 dedos', 'GIRAR_IZQUIERDA', 'CERRAR_PALA'],
  ['abierta', 'Mano abierta', 'GIRAR_DERECHA', 'ABRIR_PALA'],
  ['puno', 'Puño', 'Reposo (se detiene)', 'Reposo (se detiene)'],
  ['par_uno', '1 dedo en las dos manos', 'LUZ: encender / apagar'],
  ['par_dos', '2 dedos en las dos manos', 'SILENCIO: activar / desactivar'],
  ['par_abierta', 'Las dos manos abiertas', 'DEMO: ejecutar'],
  ['par_puno', 'Dos puños', 'DETENER inmediato'],
]);
ui.estadoControlador(ESTADOS.DESARMADO, null, null, false);
chip('p-camara', 'inactivo', 'Cerrada');
const incompat = compatible();
if (incompat) { ui.mensajeCamara(incompat, true); ui.habilitar('g-iniciar', false); }
