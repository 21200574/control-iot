// Pantallita del gemelo digital: monta el modelo 3D articulado en cualquier contenedor de cualquier
// app (Control IoT, Control Gestual, Control Sensorial). Una sola escena por página; el visor se
// puede MOVER de un contenedor a otro (p. ej. de Control a Monitoreo) sin crear otro WebGL.
//
// Uso:
//   const g = await montarGemelo({ contenedor, idVehiculo: () => 1, nombrePorId: id => 'AVANZAR' });
//   g.local('AVANZAR', 'joystick', 0)   // DEMO / modo local: solo el simulador
//   g.evento(mensajeWSS)                // REAL: solo eventos WSS válidos mueven el modelo
//   g.usarDemo() · g.armarReal() · g.espejo() · g.falla(motivo) · g.luz(true)
import { MEDIDAS, LIMITES, VELOCIDADES, MOVIMIENTOS, SYNC } from './twin-config.js?v=18';
import { crearMovimiento } from './twin-motion.js?v=18';
import { crearSync, MODOS, POSE } from './twin-sync.js?v=18';
import { construirExcavadora } from './twin-model.js?v=18';
import { crearVisor } from './twin-view.js?v=18';

const ETIQUETA = {
  AVANZAR: 'AVANZAR', RETROCEDER: 'RETROCEDER', GIRAR_IZQUIERDA: 'GIRAR BRAZO IZQUIERDA', GIRAR_DERECHA: 'GIRAR BRAZO DERECHA',
  SUBIR_BRAZO: 'SUBIR BRAZO', BAJAR_BRAZO: 'BAJAR BRAZO', CERRAR_PALA: 'GIRAR IZQUIERDA', ABRIR_PALA: 'GIRAR DERECHA', DETENER: 'DETENER',
};
export { MODOS, POSE };

function html() {
  const caja = document.createElement('div');
  caja.className = 'gm';
  caja.innerHTML = `
    <div class="gm-visor"></div>
    <div class="gm-carga" role="status"><span class="gm-spin" aria-hidden="true"></span><span class="gm-carga-txt">Cargando el modelo 3D…</span></div>
    <div class="gm-hud" aria-live="polite">
      <span class="gm-badge gm-modo">DEMO</span>
      <span class="gm-badge gm-pose" data-pose="simulada">Pose simulada</span>
      <span class="gm-badge gm-ult"></span>
    </div>
    <div class="gm-pie">
      <span class="gm-dato gm-lat" title="Latencia evento WSS → render">—</span>
      <span class="gm-dato gm-fps">—</span>
      <select class="gm-vistas" aria-label="Vista de cámara">
        <option value="">Vista…</option><option value="reset">Restablecer</option><option value="frente">Frente</option><option value="atras">Atrás</option>
        <option value="izquierda">Izquierda</option><option value="derecha">Derecha</option><option value="arriba">Arriba</option><option value="45">45°</option>
      </select>
      <button type="button" class="gm-b gm-alinear" title="Reinicia solo la pose del modelo (no mueve la excavadora)">Alinear</button>
      <button type="button" class="gm-b gm-completa" title="Pantalla completa" aria-label="Pantalla completa">⛶</button>
    </div>`;
  return caja;
}

export async function montarGemelo({ contenedor, idVehiculo, nombrePorId, rutaVendor = new URL('../../vendor/three/', import.meta.url).href, onAviso = () => {}, onFin = () => {} }) {
  const caja = html();
  contenedor.append(caja);
  const $ = sel => caja.querySelector(sel);

  let THREE, OrbitControls;
  try {
    THREE = await import('three');
    ({ OrbitControls } = await import(rutaVendor + 'OrbitControls.js'));
  } catch (e) {
    $('.gm-carga-txt').textContent = 'No se pudo cargar el modelo 3D (Three.js).';
    throw e;
  }

  const movimiento = crearMovimiento({
    medidas: MEDIDAS, limites: LIMITES, velocidades: VELOCIDADES, movimientos: MOVIMIENTOS, maxSinStopMs: SYNC.maxSinStopMs,
    onFin,
  });
  const sync = crearSync({
    movimiento, sync: SYNC, idVehiculo, nombrePorId,
    onCambio: pintar,
    onComando: c => { if (c.ok || c.detener) $('.gm-ult').textContent = `${ETIQUETA[c.nombre] ?? c.nombre}`; },
    onAviso,
  });
  const modelo = construirExcavadora(THREE, MEDIDAS);
  const visor = crearVisor({
    THREE, OrbitControls, contenedor: $('.gm-visor'), modelo, movimiento, maxDeltaS: SYNC.maxDeltaS,
    alDibujar: ({ fps }) => { sync.renderizado(); if (fps) $('.gm-fps').textContent = `${fps} FPS`; },
  });

  function pintar(e) {
    const m = $('.gm-modo');
    m.textContent = e.modo === MODOS.REAL ? (e.armado ? 'REAL' : 'REAL · desarmado') : e.modo === MODOS.ESPEJO ? 'Sigue a la unidad (WSS)' : 'DEMO · simulador';
    m.dataset.modo = e.modo;
    const p = $('.gm-pose');
    p.textContent = { [POSE.SIMULADA]: 'Pose simulada', [POSE.ESTIMADA]: 'Pose estimada (sin sensores)', [POSE.DESCONOCIDA]: 'Pose desconocida: pulsa «Alinear»' }[e.pose];
    p.dataset.pose = e.pose;
    $('.gm-lat').textContent = e.latenciaMs === null ? 'WSS→render —' : `WSS→render ${e.latenciaMs} ms`;
  }

  $('.gm-vistas').addEventListener('change', e => {
    const v = e.target.value; e.target.value = '';
    if (!v) return;
    if (v === 'reset') { visor.seguir(true); visor.restablecerVista(); } else { visor.seguir(false); visor.vista(v); }
  });
  $('.gm-alinear').addEventListener('click', () => sync.alinearPose());
  const pc = $('.gm-completa');
  pc.hidden = !visor.pantallaCompletaDisponible();
  pc.addEventListener('click', () => visor.pantallaCompleta());

  pintar(sync.estado());
  modelo.luz(true);
  $('.gm-carga').hidden = true;
  visor.iniciar();

  return {
    local: (nombre, origen, duracionMs = 0) => sync.local(nombre, origen, duracionMs),
    evento: m => sync.evento(m),
    usarDemo: motivo => sync.usarDemo(motivo),
    armarReal: (cond = { api: true, wss: true, catalogo: true }) => sync.armarReal(cond),
    espejo: () => sync.espejo(),
    falla: motivo => sync.falla(motivo),
    detener: motivo => movimiento.detenerTodo(motivo),
    luz: on => modelo.luz(on),
    estado: () => sync.estado(),
    // Mueve la pantallita a otro contenedor (una sola escena WebGL por página).
    mover(destino) { if (destino && caja.parentNode !== destino) destino.append(caja); },
    pausar: () => visor.pausar(),
    reanudar: () => visor.iniciar(),
    etiqueta: n => ETIQUETA[n] ?? n,
  };
}
