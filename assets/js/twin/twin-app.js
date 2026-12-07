// Página «Gemelo digital» (práctica 5.4): orquesta el visor 3D, la cinemática, la sincronización y las
// 4 entradas (joystick, gestos, giroscopio y voz) dentro de la aplicación CONTROL existente.
// Reutiliza la sesión, el catálogo, el cliente REST (commands.js/api.js) y el único WebSocket de CONTROL.
//
// Arbitraje: una sola entrada activa; al cambiar de entrada o de modo se envía DETENER.
// DEMO (predeterminado): las entradas mueven solo el modelo; no hay peticiones de movimiento físico.
// REAL: las entradas envían por REST y el modelo se mueve SOLO con el evento WSS válido.
import { MEDIDAS, LIMITES, VELOCIDADES, MOVIMIENTOS, SYNC, CLAVE_A_NOMBRE } from './twin-config.js?v=17';
import { crearMovimiento } from './twin-motion.js?v=17';
import { crearSync, MODOS, POSE } from './twin-sync.js?v=17';
import { construirExcavadora } from './twin-model.js?v=17';
import { crearVisor } from './twin-view.js?v=17';
import { crearFuenteJoystick } from './fuentes/fuente-joystick.js?v=17';
import { crearFuenteGestos } from './fuentes/fuente-gestos.js?v=17';
import { crearFuenteGiro } from './fuentes/fuente-giro.js?v=17';
import { crearFuenteVoz } from './fuentes/fuente-voz.js?v=17';

const $ = id => document.getElementById(id);

// Claves propias del giroscopio (5.2) → claves de CONTROL.
const TRADUCIR = { cabina_izquierda: 'pala_cerrar', cabina_derecha: 'pala_abrir', pala_subir: 'brazo_arriba', pala_bajar: 'brazo_abajo' };
const ETIQUETA = {
  AVANZAR: 'AVANZAR', RETROCEDER: 'RETROCEDER', GIRAR_IZQUIERDA: 'GIRAR BRAZO IZQUIERDA', GIRAR_DERECHA: 'GIRAR BRAZO DERECHA',
  SUBIR_BRAZO: 'SUBIR BRAZO', BAJAR_BRAZO: 'BAJAR BRAZO', CERRAR_PALA: 'GIRAR IZQUIERDA', ABRIR_PALA: 'GIRAR DERECHA',
  DETENER: 'DETENER', LUZ_ENCENDER: 'ENCENDER LUZ', LUZ_APAGAR: 'APAGAR LUZ', SILENCIO_ACTIVAR: 'ACTIVAR SILENCIO', SILENCIO_DESACTIVAR: 'DESACTIVAR SILENCIO',
};
const NOMBRE_DE_CLAVE = { ...CLAVE_A_NOMBRE, luz_on: 'LUZ_ENCENDER', luz_off: 'LUZ_APAGAR', silencio_on: 'SILENCIO_ACTIVAR', silencio_off: 'SILENCIO_DESACTIVAR' };
const CLAVE_DE_NOMBRE = Object.fromEntries(Object.entries(NOMBRE_DE_CLAVE).map(([k, v]) => [v, k]));

export async function iniciarGemelo(ctx) {
  const { commands, CONFIG, auth, createJoystick } = ctx;

  // ---------------------------------------------------------------- Three.js (carga diferida)
  $('tw-carga').hidden = false;
  $('tw-carga-txt').textContent = 'Cargando el modelo 3D…';
  let THREE, OrbitControls;
  try {
    THREE = await import('three');
    ({ OrbitControls } = await import('../../vendor/three/OrbitControls.js'));
  } catch (e) {
    $('tw-carga-txt').textContent = 'No se pudo cargar Three.js (revisa assets/vendor/three). El control sigue disponible en la vista Control.';
    throw e;
  }

  // ---------------------------------------------------------------- núcleo
  const registro = (texto, clase = '') => {
    const li = document.createElement('li');
    li.textContent = `${new Date().toLocaleTimeString('es-MX', { hour12: false })} · ${texto}`;
    if (clase) li.className = clase;
    const ol = $('tw-log'); ol.prepend(li);
    while (ol.children.length > 40) ol.lastChild.remove();
  };
  const movimiento = crearMovimiento({
    medidas: MEDIDAS, limites: LIMITES, velocidades: VELOCIDADES, movimientos: MOVIMIENTOS, maxSinStopMs: SYNC.maxSinStopMs,
    onFin: f => { if (f.motivo === 'límite' || f.motivo === 'plazo') registro(`${ETIQUETA[f.nombre] ?? f.nombre}: se detuvo por ${f.motivo === 'plazo' ? 'fin del plazo' : 'tope del mecanismo'}.`); },
  });
  const sync = crearSync({
    movimiento, sync: SYNC,
    idVehiculo: () => CONFIG.VEHICLE_ID,
    nombrePorId: id => NOMBRE_DE_CLAVE[commands.claveDe(id)] ?? null,
    onCambio: pintarEstado,
    onComando: c => { if (c.ok || c.detener) $('tw-ultimo').textContent = `${ETIQUETA[c.nombre] ?? c.nombre} · ${c.origen}`; },
    onAviso: a => { registro(a, 'mal'); pasos.aviso(a); },
  });
  const modelo = construirExcavadora(THREE, MEDIDAS);
  const visor = crearVisor({
    THREE, OrbitControls, contenedor: $('tw-visor'), modelo, movimiento, maxDeltaS: SYNC.maxDeltaS,
    alDibujar: ({ fps }) => { sync.renderizado(); if (fps) $('tw-fps').textContent = `${fps} FPS`; },
  });
  let luz = true;            // la excavadora arranca con la luz encendida (igual que CONTROL)
  let silencio = false;
  modelo.luz(luz);

  // Seguimiento solicitado → aceptado → reportado (evento WSS)
  const pasos = {
    marcar(n, texto, estado = 'ok') {
      for (let i = 1; i <= 3; i++) { const li = $(`tw-paso-${i}`); if (i > n) li.dataset.estado = ''; }
      const li = $(`tw-paso-${n}`); li.dataset.estado = estado; li.querySelector('b').textContent = texto;
    },
    aviso(t) { $('tw-aviso').textContent = t; },
  };

  // ---------------------------------------------------------------- salida común de las 4 entradas
  const esReal = () => { const e = sync.estado(); return e.modo === MODOS.REAL && e.armado; };
  const traducir = clave => {
    const k = TRADUCIR[clave] ?? clave;
    if (k === 'luz') return luz ? 'luz_off' : 'luz_on';
    if (k === 'silencio') return silencio ? 'silencio_off' : 'silencio_on';
    return k;
  };
  const salida = {
    real: esReal,
    registro,
    aviso: (t, clase) => { registro(t, clase); pasos.aviso(t); },
    // DEMO: solo el simulador (sin red)
    simular(claveOriginal, origen) {
      const clave = traducir(claveOriginal);
      if (clave === 'demo') return registro('DEMO de la base de datos: en modo DEMO del gemelo no se ejecuta (es un recorrido físico).', 'aviso');
      if (clave === 'luz_on' || clave === 'luz_off') { luz = clave === 'luz_on'; modelo.luz(luz); registro(`${origen}: ${luz ? 'luz encendida' : 'luz apagada'} (simulado)`); return; }
      if (clave === 'silencio_on' || clave === 'silencio_off') { silencio = clave === 'silencio_on'; registro(`${origen}: ${silencio ? 'silencio' : 'sonido'} (simulado)`); return; }
      const nombre = NOMBRE_DE_CLAVE[clave];
      if (!nombre) return registro(`${origen}: «${claveOriginal}» no tiene movimiento en el gemelo.`, 'aviso');
      const r = sync.local(nombre, origen, 0);
      pasos.marcar(1, `${ETIQUETA[nombre] ?? nombre} (DEMO)`, r.ok || r.detener ? 'ok' : 'mal');
    },
    // REAL: REST; el modelo espera el evento WSS
    async enviar(claveOriginal) {
      const clave = traducir(claveOriginal);
      if (clave === 'demo') throw new Error('La DEMO de la base de datos se ejecuta desde la vista Control');
      const nombre = NOMBRE_DE_CLAVE[clave] ?? clave;
      pasos.marcar(1, ETIQUETA[nombre] ?? nombre);
      const t0 = performance.now();
      try {
        const r = await commands.enviarDirecto(clave);
        if (clave === 'luz_on' || clave === 'luz_off') luz = clave === 'luz_on';
        if (clave === 'silencio_on' || clave === 'silencio_off') silencio = clave === 'silencio_on';
        pasos.marcar(2, `HTTP aceptado · ${Math.round(performance.now() - t0)} ms`);
        return r;
      } catch (e) {
        pasos.marcar(2, `Error: ${e.message}`, 'mal');
        throw e;
      }
    },
    // Joystick: decide DEMO/REAL aquí
    ordenar(clave, origen) {
      if (esReal()) salida.enviar(clave).catch(e => registro(`${origen}: no se envió ${clave}: ${e.message}`, 'mal'));
      else salida.simular(clave, origen);
    },
  };

  // Catálogo para la voz
  const catalogo = {
    token: () => auth.token(),
    listo: () => commands.tiene('detener'),
    permitidos: () => new Set(Object.keys(CLAVE_DE_NOMBRE).filter(n => commands.tiene(CLAVE_DE_NOMBRE[n]))),
    claveDeCodigo: codigo => { const k = CLAVE_DE_NOMBRE[codigo]; return k && commands.tiene(k) ? k : null; },
  };

  // ---------------------------------------------------------------- las 4 entradas y el árbitro
  const fuentes = {
    joystick: crearFuenteJoystick({ createJoystick, elMov: $('tw-stick-a'), elBrazo: $('tw-stick-b'), salida }),
    gestos: crearFuenteGestos({
      salida,
      els: { video: $('tw-video'), iniciar: $('tw-g-iniciar'), cerrar: $('tw-g-cerrar'), mensaje: $('tw-g-msg'), izq: $('tw-g-izq'), der: $('tw-g-der'), estado: $('tw-g-estado'), rearme: $('tw-g-rearme') },
    }),
    giroscopio: crearFuenteGiro({
      salida,
      els: { activar: $('tw-s-activar'), calibrar: $('tw-s-calibrar'), mantener: $('tw-s-mantener'), mensaje: $('tw-s-msg'), lectura: $('tw-s-lectura'), estado: $('tw-s-estado'), rearme: $('tw-s-rearme') },
    }),
    voz: crearFuenteVoz({
      salida, catalogo,
      els: {
        orbe: $('tw-v-orbe'), orbeTxt: $('tw-v-orbe-txt'), burbuja: $('tw-v-burbuja'), estado: $('tw-v-estado'), rearme: $('tw-v-rearme'),
        proveedor: $('tw-v-proveedor'), confirmar: $('tw-v-confirmar'), hablar: $('tw-v-hablar'), latencia: $('tw-v-latencia'),
        texto: $('tw-v-form'), textoIn: $('tw-v-texto'),
      },
    }),
  };
  let activa = 'joystick';

  function detenerTodo(motivo) {
    fuentes[activa].detener(motivo);
    if (esReal()) {
      salida.enviar('detener').catch(() => salida.aviso('No se pudo confirmar el DETENER físico (sin red o API caída). Revisa la excavadora.', 'mal'));
    } else if (sync.estado().modo === MODOS.DEMO) sync.local('DETENER', motivo, 0);
  }

  function mostrarFuente(nombre) {
    for (const b of document.querySelectorAll('[data-tw-fuente]')) b.setAttribute('aria-selected', String(b.dataset.twFuente === nombre));
    for (const p of document.querySelectorAll('[data-tw-panel]')) p.hidden = p.dataset.twPanel !== nombre;
    $('tw-modalidad').textContent = nombre;
  }
  function elegirFuente(nombre) {
    if (nombre === activa) return;
    detenerTodo(`cambio de entrada a ${nombre}`);
    fuentes[activa].desactivar();
    activa = nombre;
    fuentes[activa].activar();
    mostrarFuente(nombre);
    registro(`Entrada activa: ${nombre}. Se envió DETENER.`);
  }
  for (const b of document.querySelectorAll('[data-tw-fuente]')) b.addEventListener('click', () => elegirFuente(b.dataset.twFuente));

  // ---------------------------------------------------------------- DEMO / REAL
  const condiciones = () => ({ api: ctx.apiOk(), wss: ctx.wsEstado() === 'en_linea', catalogo: commands.tiene('detener') && Boolean(auth.token()) });
  function usarModo(modo) {
    const e = sync.estado();
    if (modo === MODOS.REAL && e.modo === MODOS.REAL && e.armado) return;
    if (modo === MODOS.DEMO && e.modo === MODOS.DEMO) return;
    detenerTodo('cambio de modo');
    if (modo === MODOS.REAL) {
      if (!window.confirm('Modo REAL: las órdenes moverán la excavadora física. Confirma que la zona está despejada, hay parada local y supervisión.')) return;
      if (sync.armarReal(condiciones())) return;
      registro('REAL habilitado: el modelo seguirá solo los eventos WSS de la unidad.', 'aviso');
    } else { sync.usarDemo(); registro('Modo DEMO: solo el simulador; sin tráfico físico.'); }
    for (const f of Object.values(fuentes)) f.cambioModo();
  }
  for (const b of document.querySelectorAll('[data-tw-modo]')) b.addEventListener('click', () => usarModo(b.dataset.twModo));

  function pintarEstado(e) {
    for (const b of document.querySelectorAll('[data-tw-modo]')) b.setAttribute('aria-pressed', String(b.dataset.twModo === e.modo && (e.modo === MODOS.DEMO || e.armado)));
    document.querySelector('.tw').dataset.modo = e.modo;
    $('tw-modo').textContent = e.modo === MODOS.REAL ? (e.armado ? 'REAL · armado' : 'REAL · DESARMADO (rearma)') : 'DEMO · solo simulador';
    $('tw-pose').textContent = { [POSE.SIMULADA]: 'Pose simulada', [POSE.ESTIMADA]: 'Pose ESTIMADA (sin sensores)', [POSE.DESCONOCIDA]: 'Pose DESCONOCIDA: alinea la excavadora y pulsa «Alinear pose»' }[e.pose];
    $('tw-pose').dataset.pose = e.pose;
    $('tw-latencia').textContent = e.latenciaMs === null ? '—' : `${e.latenciaMs} ms`;
    $('tw-real-unidad').textContent = e.modo === MODOS.REAL ? `Unidad ${CONFIG.VEHICLE_ID}` : '';
  }

  // ---------------------------------------------------------------- botones del visor
  $('tw-stop').addEventListener('click', () => { detenerTodo('botón DETENER'); registro('DETENER', 'mal'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.app').dataset.vista === 'gemelo') detenerTodo('tecla Esc'); });
  $('tw-reset-vista').addEventListener('click', () => visor.restablecerVista());
  $('tw-alinear').addEventListener('click', () => { detenerTodo('alinear pose'); sync.alinearPose(); registro('Pose visual reiniciada a la pose inicial (no mueve la excavadora física).'); });
  $('tw-seguir').addEventListener('change', e => visor.seguir(e.target.checked));
  const pc = $('tw-completa');
  pc.hidden = !visor.pantallaCompletaDisponible();
  pc.addEventListener('click', () => visor.pantallaCompleta());
  for (const b of document.querySelectorAll('[data-tw-vista]')) b.addEventListener('click', () => { $('tw-seguir').checked = false; visor.seguir(false); visor.vista(b.dataset.twVista); });

  // ---------------------------------------------------------------- arranque
  pintarEstado(sync.estado());
  fuentes.joystick.activar();
  mostrarFuente('joystick');
  $('tw-carga').hidden = true;
  visor.iniciar();
  registro(`Modelo cargado: ${MEDIDAS.totalLargo * 100} × ${MEDIDAS.totalAncho * 100} × ${MEDIDAS.totalAlto * 100} cm. Modo DEMO.`);

  // ---------------------------------------------------------------- API para app.js
  return {
    activar() { visor.iniciar(); },
    desactivar() {
      detenerTodo('salida de la vista Gemelo');
      fuentes[activa].desactivar();
      activa = 'joystick'; fuentes.joystick.activar(); mostrarFuente('joystick');
      sync.usarDemo(); visor.pausar();
    },
    onEvent(m) {
      const r = sync.evento(m);
      if (m?.tipo === 'movimiento_manual' && Number(m.id_vehiculo) === Number(CONFIG.VEHICLE_ID)) {
        const nombre = NOMBRE_DE_CLAVE[commands.claveDe(m.id_comando)];
        if (nombre === 'LUZ_ENCENDER' || nombre === 'LUZ_APAGAR') { luz = nombre === 'LUZ_ENCENDER'; if (esReal()) modelo.luz(luz); }
        if (nombre) pasos.marcar(3, `${ETIQUETA[nombre] ?? nombre}${r.aplicado ? '' : ` (${r.motivo})`}`, r.aplicado || !esReal() ? 'ok' : 'aviso');
      }
    },
    onWsState(s) {
      if (s !== 'en_linea' && sync.estado().modo === MODOS.REAL && sync.estado().armado) {
        fuentes[activa].fallar?.('WSS no disponible');
        sync.falla('se perdió el WebSocket');
      }
    },
    onApi(ok) {
      if (!ok && sync.estado().modo === MODOS.REAL && sync.estado().armado) { fuentes[activa].fallar?.('API no disponible'); sync.falla('la API no responde'); }
    },
    onSesion(hay) { if (!hay) { detenerTodo('sesión cerrada'); sync.usarDemo(); } },
  };
}
