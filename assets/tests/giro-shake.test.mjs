import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_GIRO as CONFIG } from '../js/entradas/giro/config-giro.js';
import { paso, ESTADO_INICIAL, proyectarVertical, aceleracionLineal, validarGravedad, gravedadEstimada } from '../js/entradas/giro/shake-engine.js';

const cfg = { ...CONFIG.SACUDIDA, filtro: 1 };   // sin filtro para medir tiempos exactos
// Ejecuta una serie [ms, aceleración vertical] cada 20 ms y devuelve los eventos.
function correr(perfil, c = cfg) {
  let e = { ...ESTADO_INICIAL }, t = 1000; const eventos = [];
  for (const [dur, v] of perfil) for (let i = 0; i < dur; i += 20) {
    t += 20; const r = paso(e, { t, vertical: v }, c); e = r.estado; if (r.evento) eventos.push([r.evento, t]);
  }
  return eventos;
}

test('sacudida hacia arriba: impulso y frenado dentro de la ventana', () => {
  assert.deepEqual(correr([[100, 0], [140, 8], [80, -6], [400, 0]]).map(x => x[0]), ['arriba']);
});

test('sacudida hacia abajo', () => {
  assert.deepEqual(correr([[100, 0], [140, -8], [80, 6], [400, 0]]).map(x => x[0]), ['abajo']);
});

test('el frenado NO cuenta como otra orden (bloqueo 800 ms)', () => {
  const ev = correr([[100, 0], [140, 8], [200, -9], [200, 7], [600, 0]]);
  assert.equal(ev.length, 1);
});

test('sin frenado dentro de la ventana (400 ms) no es sacudida', () => {
  assert.deepEqual(correr([[100, 0], [500, 8], [100, -6], [600, 0]]), []);
});

test('frenado demasiado rápido (<80 ms) se descarta como ruido', () => {
  assert.deepEqual(correr([[100, 0], [40, 8], [40, -8], [600, 0]]), []);
});

test('movimientos cotidianos bajo el umbral no disparan nada', () => {
  assert.deepEqual(correr([[200, 2], [200, -3], [200, 3.5], [200, -3.5]]), []);
});

test('una sacudida suave (4.5 m/s²) también se reconoce', () => {
  assert.deepEqual(correr([[100, 0], [140, 4.5], [80, -3], [400, 0]]).map(x => x[0]), ['arriba']);
});

test('dos sacudidas separadas por más del bloqueo se reconocen las dos', () => {
  const ev = correr([[100, 0], [140, 8], [80, -6], [900, 0], [140, -8], [80, 6], [300, 0]]);
  assert.deepEqual(ev.map(x => x[0]), ['arriba', 'abajo']);
});

test('valores null reinician el detector sin eventos', () => {
  const r = paso({ ...ESTADO_INICIAL, fase: 'impulso', dir: 'arriba', inicio: 0 }, { t: 100, vertical: null }, cfg);
  assert.equal(r.evento, null); assert.equal(r.estado.fase, 'reposo');
});

test('proyección al eje vertical del mundo', () => {
  assert.ok(Math.abs(proyectarVertical({ x: 0, y: 0, z: 5 }, 0, 0) - 5) < 1e-9);    // plano
  assert.ok(Math.abs(proyectarVertical({ x: 0, y: 5, z: 0 }, 90, 0) - 5) < 1e-9);   // vertical
  assert.ok(Math.abs(proyectarVertical({ x: 5, y: 0, z: 0 }, 0, 0)) < 1e-9);        // horizontal no cuenta
});

test('acceleration null: se estima con la gravedad y se valida (incluye signo invertido)', () => {
  const quieto = Array.from({ length: 10 }, () => { const g = gravedadEstimada(40, 5); return { beta: 40, gamma: 5, acelG: g }; });
  assert.deepEqual([validarGravedad(quieto).fiable, validarGravedad(quieto).signo], [true, 1]);
  const invertido = quieto.map(m => ({ ...m, acelG: { x: -m.acelG.x, y: -m.acelG.y, z: -m.acelG.z } }));
  assert.equal(validarGravedad(invertido).signo, -1);
  const malo = quieto.map(m => ({ ...m, acelG: { x: 7, y: 7, z: 7 } }));
  assert.equal(validarGravedad(malo).fiable, false);
  const lin = aceleracionLineal({ acel: null, acelG: gravedadEstimada(40, 5), beta: 40, gamma: 5 });
  assert.ok(Math.hypot(lin.x, lin.y, lin.z) < 1e-9);
  assert.equal(aceleracionLineal({ acel: { x: 1, y: 2, z: 3 } }).origen, 'acceleration');
});
