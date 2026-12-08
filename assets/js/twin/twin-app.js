// Gemelo digital dentro de la vista CONTROL (práctica 5.4) y en MONITOREO.
//
// CONTROL: barra «Entrada» (Joystick · Gestos · Giroscopio · Voz IA, una sola activa) + DEMO/REAL +
//          pantallita 3D debajo de los controles. Los joysticks y botones de siempre pasan por aquí:
//          en DEMO solo mueven el modelo (sin tráfico físico); en REAL envían por REST como antes y el
//          modelo se mueve SOLO con el evento WSS válido.
// MONITOREO: la misma pantallita (se mueve de contenedor) en modo ESPEJO: sigue a la unidad por WSS.
// Cambiar de entrada, de modo o de vista envía DETENER.
import { CLAVE_A_NOMBRE } from './twin-config.js?v=20';
import { montarGemelo, MODOS } from './mini-gemelo.js?v=20';
import { crearFuenteGestos } from './fuentes/fuente-gestos.js?v=20';
import { crearFuenteGiro } from './fuentes/fuente-giro.js?v=20';
import { crearFuenteVoz } from './fuentes/fuente-voz.js?v=20';

const $ = id => document.getElementById(id);
const TRADUCIR = { cabina_izquierda: 'pala_cerrar', cabina_derecha: 'pala_abrir', pala_subir: 'brazo_arriba', pala_bajar: 'brazo_abajo' };
const NOMBRE_DE_CLAVE = { ...CLAVE_A_NOMBRE, luz_on: 'LUZ_ENCENDER', luz_off: 'LUZ_APAGAR', silencio_on: 'SILENCIO_ACTIVAR', silencio_off: 'SILENCIO_DESACTIVAR' };
const CLAVE_DE_NOMBRE = Object.fromEntries(Object.entries(NOMBRE_DE_CLAVE).map(([k, v]) => [v, k]));

export async function iniciarGemelo(ctx) {
  const { commands, CONFIG, auth, api, ui } = ctx;
  const app = document.querySelector('.app');

  const gemelo = await montarGemelo({
    contenedor: $('slot-control'),
    idVehiculo: () => CONFIG.VEHICLE_ID,
    nombrePorId: id => NOMBRE_DE_CLAVE[commands.claveDe(id)] ?? null,
    onAviso: a => aviso(a),
  });

  let luz = true, silencio = false;          // la excavadora arranca con luz encendida y sonido activo
  let activa = 'joystick';
  let reproduccion = null;                   // DEMO de la BD reproducida en el simulador
  const aviso = t => { $('tw-aviso').textContent = t; };
  const esReal = () => { const e = gemelo.estado(); return e.modo === MODOS.REAL && e.armado; };
  const enDemo = () => gemelo.estado().modo === MODOS.DEMO;
  const traducir = clave => {
    const k = TRADUCIR[clave] ?? clave;
    if (k === 'luz') return luz ? 'luz_off' : 'luz_on';
    if (k === 'silencio') return silencio ? 'silencio_off' : 'silencio_on';
    return k;
  };

  // ---------------------------------------------------------------- salida común de las entradas
  const salida = {
    real: esReal,
    registro: t => ui.setAction(t, 'info'),
    aviso: (t, clase) => { aviso(t); ui.setAction(t, clase === 'mal' ? 'error' : 'info'); },
    simular(claveOriginal, origen) {
      const clave = traducir(claveOriginal);
      if (clave === 'demo') return ui.setAction('DEMO: usa los botones DEMO de abajo.', 'info');
      if (clave === 'luz_on' || clave === 'luz_off') { luz = clave === 'luz_on'; gemelo.luz(luz); ctx.alInterruptor('luz', luz); return; }
      if (clave === 'silencio_on' || clave === 'silencio_off') { silencio = clave === 'silencio_on'; ctx.alInterruptor('silencio', silencio); return; }
      const nombre = NOMBRE_DE_CLAVE[clave];
      if (!nombre) return;
      gemelo.local(nombre, origen, 0);
      ui.setAction(`DEMO (${origen}): ${gemelo.etiqueta(nombre)} — solo el modelo 3D, sin mover la excavadora`, 'info');
    },
    async enviar(claveOriginal) {
      const clave = traducir(claveOriginal);
      if (clave === 'demo') throw new Error('La DEMO se ejecuta con los botones DEMO');
      ctx.onStatus('solicitado', clave);
      try {
        const r = await commands.enviarDirecto(clave);
        if (clave === 'luz_on' || clave === 'luz_off') { luz = clave === 'luz_on'; ctx.alInterruptor('luz', luz); }
        if (clave === 'silencio_on' || clave === 'silencio_off') { silencio = clave === 'silencio_on'; ctx.alInterruptor('silencio', silencio); }
        ctx.onStatus('aceptado', clave);
        return r;
      } catch (e) { ctx.onStatus('error', clave, e.message); throw e; }
    },
  };

  // ---------------------------------------------------------------- entradas 2, 3 y 4
  const catalogo = {
    token: () => auth.token(),
    listo: () => commands.tiene('detener'),
    permitidos: () => new Set(Object.keys(CLAVE_DE_NOMBRE).filter(n => commands.tiene(CLAVE_DE_NOMBRE[n]))),
    claveDeCodigo: codigo => { const k = CLAVE_DE_NOMBRE[codigo]; return k && commands.tiene(k) ? k : null; },
  };
  const fuentes = {
    joystick: { nombre: 'joystick', activar() {}, desactivar() {}, detener() {}, cambioModo() {} },
    gestos: crearFuenteGestos({ salida, els: { video: $('tw-video'), iniciar: $('tw-g-iniciar'), cerrar: $('tw-g-cerrar'), mensaje: $('tw-g-msg'), izq: $('tw-g-izq'), der: $('tw-g-der'), estado: $('tw-g-estado'), rearme: $('tw-g-rearme') } }),
    giroscopio: crearFuenteGiro({ salida, els: { activar: $('tw-s-activar'), calibrar: $('tw-s-calibrar'), mantener: $('tw-s-mantener'), mensaje: $('tw-s-msg'), lectura: $('tw-s-lectura'), estado: $('tw-s-estado'), rearme: $('tw-s-rearme') } }),
    voz: crearFuenteVoz({
      salida, catalogo,
      els: {
        orbe: $('tw-v-orbe'), orbeTxt: $('tw-v-orbe-txt'), burbuja: $('tw-v-burbuja'), estado: $('tw-v-estado'), rearme: $('tw-v-rearme'),
        proveedor: $('tw-v-proveedor'), confirmar: $('tw-v-confirmar'), hablar: $('tw-v-hablar'), latencia: $('tw-v-latencia'),
        texto: $('tw-v-form'), textoIn: $('tw-v-texto'),
      },
    }),
  };

  // ---------------------------------------------------------------- DETENER y árbitro
  function pararReproduccion() { if (reproduccion) { reproduccion.cancelada = true; reproduccion = null; } }
  function detenerTodo(motivo) {
    pararReproduccion();
    fuentes[activa].detener(motivo);
    if (esReal()) commands.stop(true);
    else gemelo.local('DETENER', motivo, 0);
  }

  function mostrarFuente(nombre) {
    app.dataset.entrada = nombre;
    for (const b of document.querySelectorAll('[data-tw-fuente]')) b.setAttribute('aria-selected', String(b.dataset.twFuente === nombre));
    for (const p of document.querySelectorAll('[data-tw-panel]')) p.hidden = p.dataset.twPanel !== nombre;
  }
  function elegirFuente(nombre) {
    if (nombre === activa) return;
    detenerTodo(`cambio de entrada a ${nombre}`);
    fuentes[activa].desactivar();
    activa = nombre;
    fuentes[activa].activar();
    mostrarFuente(nombre);
    ui.setAction(`Entrada activa: ${nombre}. Se envió DETENER.`, 'info');
  }
  for (const b of document.querySelectorAll('[data-tw-fuente]')) b.addEventListener('click', () => elegirFuente(b.dataset.twFuente));

  // ---------------------------------------------------------------- DEMO / REAL
  const condiciones = () => ({ api: ctx.apiOk(), wss: ctx.wsEstado() === 'en_linea', catalogo: commands.tiene('detener') && Boolean(auth.token()) });
  function pintarModo() {
    const e = gemelo.estado();
    for (const b of document.querySelectorAll('[data-tw-modo]')) b.setAttribute('aria-pressed', String(b.dataset.twModo === e.modo && (e.modo === MODOS.DEMO || e.armado)));
    app.dataset.modo = e.modo;
  }
  function usarModo(modo) {
    const e = gemelo.estado();
    if (modo === MODOS.REAL && e.modo === MODOS.REAL && e.armado) return;
    if (modo === MODOS.DEMO && e.modo === MODOS.DEMO) return;
    detenerTodo('cambio de modo');
    if (modo === MODOS.REAL) {
      if (!window.confirm('Modo REAL: las órdenes moverán la excavadora física. Confirma que la zona está despejada, hay parada local y supervisión.')) return;
      const falta = gemelo.armarReal(condiciones());
      if (falta) { aviso(`No se habilitó REAL: ${falta}.`); return; }
      ui.setAction('REAL habilitado: los controles mueven la excavadora; el modelo 3D sigue los eventos WSS.', 'info');
    } else {
      gemelo.usarDemo();
      ui.setAction('Modo DEMO: los controles solo mueven el modelo 3D (sin tráfico físico).', 'info');
    }
    aviso('');
    for (const f of Object.values(fuentes)) f.cambioModo();
    pintarModo();
  }
  for (const b of document.querySelectorAll('[data-tw-modo]')) b.addEventListener('click', () => usarModo(b.dataset.twModo));

  // ---------------------------------------------------------------- DEMO de la BD reproducida en el simulador
  async function reproducirDemo(idDemo) {
    pararReproduccion();
    let pasos;
    try { pasos = await api.getMovimientosDemo(idDemo); } catch (e) { return ui.setAction(`No se pudieron leer los pasos de la DEMO: ${e.message}`, 'error'); }
    const lista = (Array.isArray(pasos) ? pasos : []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
    const r = { cancelada: false }; reproduccion = r;
    ui.setAction(`DEMO en el simulador (${lista.length} pasos, sin mover la excavadora)`, 'info');
    for (const p of lista) {
      if (r.cancelada || !enDemo()) return;
      const nombre = p.comando ? String(p.comando).toUpperCase() : NOMBRE_DE_CLAVE[commands.claveDe(p.id_comando)];
      if (nombre) gemelo.local(nombre, 'DEMO de la BD', Number(p.duracion_ms) || 1000);
      await new Promise(ok => setTimeout(ok, (Number(p.duracion_ms) || 0) + (Number(p.pausa_ms) || 0)));
    }
    if (!r.cancelada) { gemelo.local('DETENER', 'fin de la DEMO', 0); ui.setAction('DEMO terminada en el simulador.', 'info'); }
    if (reproduccion === r) reproduccion = null;
  }

  // ---------------------------------------------------------------- arranque
  mostrarFuente('joystick');
  pintarModo();

  // ---------------------------------------------------------------- API para app.js
  return {
    // Joysticks y botones de la vista Control. Devuelven true si los atendió (DEMO);
    // false = REAL: app.js usa su flujo de siempre (REST con prioridad de DETENER).
    joystick(clave) { if (activa !== 'joystick') return true; if (esReal()) return false; salida.simular(clave, 'joystick'); return true; },
    joystickSoltar() { if (activa !== 'joystick') return true; if (esReal()) return false; gemelo.local('DETENER', 'joystick liberado', 0); ui.setAction('DEMO (joystick): DETENER', 'info'); return true; },
    detener() { detenerTodo('botón DETENER'); return true; },
    interruptor(grupo) { if (esReal()) return false; salida.simular(grupo, 'botón'); return true; },
    demo(idDemo) { if (esReal()) return false; reproducirDemo(idDemo); return true; },
    real: esReal,
    alEntrarVista(vista) {
      if (vista === 'control') { gemelo.mover($('slot-control')); gemelo.reanudar(); if (gemelo.estado().modo === MODOS.ESPEJO) { gemelo.usarDemo(); pintarModo(); } }
      else if (vista === 'monitoreo') {
        detenerTodo('cambio a Monitoreo'); fuentes[activa].desactivar(); activa = 'joystick'; mostrarFuente('joystick');
        gemelo.mover($('slot-monitor')); gemelo.espejo(); gemelo.reanudar(); pintarModo();
      } else if (['sensorial', 'gestos', 'voz'].includes(vista)) {
        // Sensorial, Gestos y Voz IA manejan el modelo ellas mismas (ext/gemelo.js): aquí se deja en DEMO.
        detenerTodo(`cambio a ${vista}`); fuentes[activa].desactivar(); activa = 'joystick'; mostrarFuente('joystick');
        gemelo.mover($('slot-ext')); gemelo.usarDemo(); gemelo.reanudar(); pintarModo();
      } else gemelo.pausar();
    },
    instancia: gemelo,            // la misma escena 3D, para Sensorial, Gestos y Voz IA
    onEvent(m) {
      gemelo.evento(m);
      if (m?.tipo === 'movimiento_manual' && Number(m.id_vehiculo) === Number(CONFIG.VEHICLE_ID) && !enDemo()) {
        const n = NOMBRE_DE_CLAVE[commands.claveDe(m.id_comando)];
        if (n === 'LUZ_ENCENDER' || n === 'LUZ_APAGAR') gemelo.luz(n === 'LUZ_ENCENDER');
      }
    },
    onWsState(s) {
      if (s === 'en_linea') return;
      if (esReal()) { fuentes[activa].fallar?.('WSS no disponible'); gemelo.falla('se perdió el WebSocket'); pintarModo(); aviso('REAL desarmado: se perdió el WebSocket. Revisa la excavadora y vuelve a habilitar REAL.'); }
      else if (gemelo.estado().modo === MODOS.ESPEJO) gemelo.falla('WSS desconectado');
    },
    onApi(ok) { if (!ok && esReal()) { fuentes[activa].fallar?.('API no disponible'); gemelo.falla('la API no responde'); pintarModo(); } },
    onSesion(hay) { if (!hay) { detenerTodo('sesión cerrada'); if (gemelo.estado().modo === MODOS.REAL) gemelo.usarDemo(); pintarModo(); } },
  };
}
