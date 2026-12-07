// Pruebas con datos sintéticos de la cinemática y la sincronización del gemelo (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEDIDAS, LIMITES, VELOCIDADES, MOVIMIENTOS, SYNC } from '../js/twin/twin-config.js';
import { crearMovimiento, angulosAcoplados, normalizarRad } from '../js/twin/twin-motion.js';
import { crearSync, MODOS, POSE } from '../js/twin/twin-sync.js';

const cerca = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

function armar(extra = {}) {
  const fines = [];
  const mov = crearMovimiento({ medidas: MEDIDAS, limites: LIMITES, velocidades: VELOCIDADES, movimientos: MOVIMIENTOS, maxSinStopMs: SYNC.maxSinStopMs, onFin: f => fines.push(f), ...extra });
  // simula fotogramas de 1/60 s
  const correr = (desde, ms, paso = 1000 / 60) => { let t = desde; while (t < desde + ms - 1e-9) { const d = Math.min(paso, desde + ms - t); t += d; mov.actualizar(d / 1000, t); } return t; };
  return { mov, fines, correr };
}

test('AVANZAR mueve hacia +X a la velocidad de la oruga y se detiene al vencer el plazo', () => {
  const { mov, fines, correr } = armar();
  mov.iniciar('AVANZAR', 0, 1000);
  correr(0, 1500);
  cerca(mov.pose().x, VELOCIDADES.oruga * 1, 1e-3);
  cerca(mov.pose().z, 0);
  assert.deepEqual(fines.at(-1), { canal: 'a', nombre: 'AVANZAR', motivo: 'plazo' });
  assert.equal(mov.enMovimiento(), false);
});

test('RETROCEDER va en sentido contrario y las dos orugas recorren lo mismo', () => {
  const { mov, correr } = armar();
  mov.iniciar('RETROCEDER', 0, 500);
  correr(0, 500);
  assert.ok(mov.pose().x < 0);
  cerca(mov.pose().orugaIzq, mov.pose().orugaDer);
});

test('CERRAR_PALA gira todo el vehículo a la izquierda en su lugar (orugas opuestas)', () => {
  const { mov, correr } = armar();
  mov.iniciar('CERRAR_PALA', 0, 1000);
  correr(0, 1000);
  const p = mov.pose();
  const esperado = (2 * VELOCIDADES.giroOruga * 1) / MEDIDAS.separacionOrugas;   // ω = (vD − vI)/separación
  cerca(p.rumbo, esperado, 1e-3);
  cerca(p.x, 0, 1e-9); cerca(p.z, 0, 1e-9);
  cerca(p.orugaIzq, -p.orugaDer);
});

test('ABRIR_PALA gira a la derecha (rumbo negativo)', () => {
  const { mov, correr } = armar();
  mov.iniciar('ABRIR_PALA', 0, 300);
  correr(0, 300);
  assert.ok(mov.pose().rumbo < 0);
});

test('GIRAR_IZQUIERDA gira solo la torreta y se detiene en el tope de 155°', () => {
  const { mov, fines, correr } = armar();
  mov.iniciar('GIRAR_IZQUIERDA', 0, 60000);
  correr(0, 10000);
  assert.equal(mov.pose().torreta, LIMITES.torreta.max);
  assert.equal(mov.pose().x, 0);
  assert.equal(fines.at(-1).motivo, 'límite');
  // ya en el tope no vuelve a arrancar hacia el mismo lado
  assert.equal(mov.iniciar('GIRAR_IZQUIERDA', 10000, 1000).ok, false);
  // hacia el otro lado sí
  assert.equal(mov.iniciar('GIRAR_DERECHA', 10000, 1000).ok, true);
});

test('SUBIR_BRAZO mueve pluma, brazo y cucharón acoplados y respeta el límite', () => {
  const { mov, correr } = armar();
  const antes = mov.pose();
  mov.iniciar('SUBIR_BRAZO', 0, 500);
  correr(0, 500);
  const p = mov.pose();
  cerca(p.pluma, Math.min(LIMITES.pluma.max, LIMITES.pluma.inicial + VELOCIDADES.pluma * 0.5), 1e-3);
  assert.notEqual(p.brazo, antes.brazo);
  assert.notEqual(p.cucharon, antes.cucharon);
  assert.deepEqual({ brazo: p.brazo, cucharon: p.cucharon }, angulosAcoplados(p.pluma, LIMITES));
  mov.iniciar('BAJAR_BRAZO', 1000, 60000);
  correr(1000, 20000);
  assert.equal(mov.pose().pluma, LIMITES.pluma.min);
});

test('DETENER para los dos canales al instante', () => {
  const { mov, fines, correr } = armar();
  mov.iniciar('AVANZAR', 0, 5000);
  mov.iniciar('SUBIR_BRAZO', 0, 5000);
  correr(0, 200);
  const x = mov.pose().x;
  mov.iniciar('DETENER', 200);
  correr(200, 1000);
  assert.equal(mov.pose().x, x);
  assert.equal(mov.enMovimiento(), false);
  assert.equal(fines.filter(f => f.motivo === 'DETENER').length, 2);
});

test('sin STOP el movimiento no pasa del tope del firmware (60 s)', () => {
  const { mov, fines, correr } = armar();
  mov.iniciar('AVANZAR', 0, 0);
  correr(0, 70000, 100);
  cerca(mov.pose().x, VELOCIDADES.oruga * 60, 1e-3);
  assert.equal(fines.at(-1).motivo, 'plazo');
});

test('un comando nuevo del mismo canal reemplaza al anterior; el otro canal sigue', () => {
  const { mov } = armar();
  mov.iniciar('AVANZAR', 0, 5000);
  mov.iniciar('SUBIR_BRAZO', 0, 5000);
  mov.iniciar('GIRAR_DERECHA', 10, 5000);
  const a = mov.activos();
  assert.equal(a.a.nombre, 'GIRAR_DERECHA');
  assert.equal(a.b.nombre, 'SUBIR_BRAZO');
});

test('comando sin movimiento (LUZ) no hace nada y lo informa', () => {
  const { mov } = armar();
  assert.equal(mov.iniciar('LUZ_ENCENDER', 0, 1000).ok, false);
});

test('normalizarRad mantiene el rumbo en (−π, π]', () => {
  cerca(normalizarRad(3 * Math.PI), Math.PI);
  cerca(normalizarRad(-3 * Math.PI / 2), Math.PI / 2);
});

// ---------------------------------------------------------------- sincronización
function armarSync() {
  const { mov, correr } = armar();
  let t = 0; const avisos = [];
  const ids = { 1: 'AVANZAR', 2: 'RETROCEDER', 13: 'DETENER', 5: 'SUBIR_BRAZO' };
  const s = crearSync({ movimiento: mov, sync: SYNC, idVehiculo: () => 1, nombrePorId: id => ids[id] ?? null, ahora: () => t, onAviso: a => avisos.push(a) });
  return { s, mov, correr, avisos, setT: v => { t = v; } };
}
const ev = (id_comando, fecha, extra = {}) => ({ tipo: 'movimiento_manual', id_vehiculo: 1, id_comando, fecha_hora: fecha, ...extra });
const ok = { api: true, wss: true, catalogo: true };

test('DEMO es el modo inicial y los comandos locales mueven el modelo', () => {
  const { s, mov } = armarSync();
  assert.equal(s.estado().modo, MODOS.DEMO);
  assert.equal(s.local('AVANZAR', 'joystick', 500).ok, true);
  assert.equal(mov.enMovimiento(), true);
});

test('en DEMO los eventos WSS no mueven el modelo', () => {
  const { s, mov } = armarSync();
  assert.equal(s.evento(ev(1, '2026-12-07T10:00:00')).aplicado, false);
  assert.equal(mov.enMovimiento(), false);
});

test('REAL exige API, WSS y catálogo con DETENER', () => {
  const { s, avisos } = armarSync();
  assert.notEqual(s.armarReal({ api: true, wss: false, catalogo: true }), '');
  assert.equal(s.estado().modo, MODOS.DEMO);
  assert.match(avisos.at(-1), /WebSocket/);
  assert.equal(s.armarReal(ok), '');
  assert.equal(s.estado().modo, MODOS.REAL);
  assert.equal(s.estado().pose, POSE.ESTIMADA);
});

test('en REAL el modelo solo se mueve con eventos WSS válidos, no con comandos locales', () => {
  const { s, mov } = armarSync();
  s.armarReal(ok);
  assert.equal(s.local('AVANZAR', 'joystick', 500).ok, false);
  assert.equal(mov.enMovimiento(), false);
  assert.equal(s.evento(ev(1, '2026-12-07T10:00:00')).aplicado, true);
  assert.equal(mov.enMovimiento(), true);
  assert.equal(s.evento(ev(13, '2026-12-07T10:00:01')).aplicado, true);
  assert.equal(mov.enMovimiento(), false);
});

test('filtra otro vehículo, tipos ajenos, ids desconocidos, duplicados y eventos obsoletos', () => {
  const { s } = armarSync();
  s.armarReal(ok);
  assert.equal(s.evento({ ...ev(1, 'a'), id_vehiculo: 2 }).motivo, 'otro vehículo');
  assert.equal(s.evento({ tipo: 'estado_inicial', id_vehiculo: 1 }).motivo, 'tipo ignorado');
  assert.match(s.evento(ev(99, '2026-12-07T10:00:00')).motivo, /desconocido/);
  assert.equal(s.evento(ev(1, '2026-12-07T10:00:05')).aplicado, true);
  assert.equal(s.evento(ev(1, '2026-12-07T10:00:05')).motivo, 'duplicado');
  assert.equal(s.evento(ev(2, '2026-12-07T10:00:01')).motivo, 'obsoleto');
  assert.equal(s.evento(null).aplicado, false);
});

test('los pasos de una DEMO de la BD usan su duracion_ms', () => {
  const { s, mov } = armarSync();
  s.armarReal(ok);
  const r = s.evento({ tipo: 'demo_movimiento', id_vehiculo: 1, id_comando: 5, comando: 'SUBIR_BRAZO', duracion_ms: 800, orden: 1, fecha_hora: '2026-12-07T10:00:00' });
  assert.equal(r.aplicado, true);
  assert.equal(r.plazo, 800);
  assert.equal(mov.activos().b.nombre, 'SUBIR_BRAZO');
});

test('pérdida de WSS en REAL: parada visual, desarme, pose desconocida y sin replay', () => {
  const { s, mov, avisos } = armarSync();
  s.armarReal(ok);
  s.evento(ev(1, '2026-12-07T10:00:00'));
  s.falla('WSS desconectado');
  assert.equal(mov.enMovimiento(), false);
  assert.equal(s.estado().armado, false);
  assert.equal(s.estado().pose, POSE.DESCONOCIDA);
  assert.match(avisos.at(-1), /DETENER/);
  // eventos que lleguen mientras está desarmado no mueven nada
  assert.equal(s.evento(ev(1, '2026-12-07T10:00:09')).aplicado, false);
  // rearme manual: la pose sigue desconocida hasta alinearla
  s.armarReal(ok);
  assert.equal(s.estado().pose, POSE.DESCONOCIDA);
  s.alinearPose();
  assert.equal(s.estado().pose, POSE.ESTIMADA);
});

test('latencia recepción → render', () => {
  const { s, setT } = armarSync();
  s.armarReal(ok);
  setT(100); s.evento(ev(1, '2026-12-07T10:00:00'));
  setT(116); s.renderizado();
  assert.equal(s.estado().latenciaMs, 16);
});

test('volver a DEMO detiene todo', () => {
  const { s, mov } = armarSync();
  s.armarReal(ok);
  s.evento(ev(1, '2026-12-07T10:00:00'));
  s.usarDemo();
  assert.equal(mov.enMovimiento(), false);
  assert.equal(s.estado().modo, MODOS.DEMO);
});

test('ESPEJO (Monitoreo) sigue eventos WSS sin armar y no acepta comandos locales', () => {
  const { s, mov } = armarSync();
  s.espejo();
  assert.equal(s.estado().modo, MODOS.ESPEJO);
  assert.equal(s.local('AVANZAR', 'joystick', 500).ok, false);
  assert.equal(s.evento(ev(1, '2026-12-07T11:00:00')).aplicado, true);
  assert.equal(mov.enMovimiento(), true);
  s.falla('WSS');
  assert.equal(mov.enMovimiento(), false);
  assert.equal(s.estado().pose, POSE.DESCONOCIDA);
  assert.equal(s.estado().modo, MODOS.ESPEJO);
});
