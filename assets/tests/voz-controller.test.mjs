import test from 'node:test';
import assert from 'node:assert/strict';
import { crearControladorVoz, validarPropuesta, ESTADOS_VOZ as E } from '../js/entradas/voz/voice-controller.js';

const PERMITIDOS = new Set(['AVANZAR', 'RETROCEDER', 'GIRAR_IZQUIERDA', 'GIRAR_DERECHA', 'SUBIR_BRAZO', 'BAJAR_BRAZO',
  'ABRIR_PALA', 'CERRAR_PALA', 'LUZ_ENCENDER', 'LUZ_APAGAR', 'SILENCIO_ACTIVAR', 'SILENCIO_DESACTIVAR', 'DETENER']);
const CLAVE = { AVANZAR: 'adelante', RETROCEDER: 'atras', DETENER: 'detener', LUZ_ENCENDER: 'luz_on', SUBIR_BRAZO: 'pala_subir' };
const ok = (x = {}) => ({ valido: true, transcripcion: 'avanza un poco', codigo: 'AVANZAR', duracion_ms: 500, ...x });
const flush = () => new Promise(r => setImmediate(r));

function crear({ falla = null } = {}) {
  const enviados = [], eventos = [], timers = []; let t = 0;
  const c = crearControladorVoz({
    config: { permitidos: () => PERMITIDOS, durMin: 500, durMax: 1000, vigenciaMs: 20000 },
    enviar: clave => { enviados.push(clave); return falla?.(clave) ? Promise.reject(new Error('HTTP 503')) : Promise.resolve({}); },
    claveDe: codigo => CLAVE[codigo] ?? null,
    onEvento: e => eventos.push(e),
    programar: (fn, ms) => { timers.push({ fn, ms, en: t + ms }); return timers.length; },
    cancelar: id => { if (timers[id - 1]) timers[id - 1].fn = () => {}; },
    ahora: () => t,
  });
  const avanzar = async ms => { t += ms; for (const x of timers.filter(x => x.en <= t && !x.hecho)) { x.hecho = true; await x.fn(); await flush(); } };
  const proponer = p => { c.grabar(); const g = c.interpretando(); return c.recibir(p, g); };
  return { c, enviados, eventos, avanzar, proponer };
}

test('JSON sintético inválido: ninguno genera propuesta', () => {
  const malos = [null, [], 'AVANZAR', ok({ codigo: 'VOLAR' }), ok({ codigo: 'DEMO' }), ok({ codigo: 'SUBIR_PALA' }),
    ok({ duracion_ms: -1 }), ok({ duracion_ms: 5000 }), ok({ duracion_ms: '500' }), ok({ duracion_ms: 600.5 }),
    ok({ valido: 'true' }), ok({ valido: false }), ok({ codigo: null }), ok({ transcripcion: 3 }), { codigo: 'AVANZAR' }];
  for (const m of malos) assert.equal(validarPropuesta(m, { permitidos: PERMITIDOS }).ok, false, JSON.stringify(m));
});

test('propuesta válida, normalización de código y sin pulso para DETENER/luz', () => {
  assert.equal(validarPropuesta(ok({ codigo: 'avanzar' }), { permitidos: PERMITIDOS }).codigo, 'AVANZAR');
  assert.equal(validarPropuesta(ok({ codigo: 'DETENER', duracion_ms: 0 }), { permitidos: PERMITIDOS }).duracion_ms, 0);
  assert.equal(validarPropuesta(ok({ codigo: 'LUZ_ENCENDER', duracion_ms: 9999 }), { permitidos: PERMITIDOS }).ok, true);
});

test('flujo completo real: propuesta → confirmar → orden → DETENER al terminar el pulso', async () => {
  const k = crear();
  assert.equal(k.proponer(ok({ duracion_ms: 800 })).clave, 'adelante');
  assert.equal(k.c.obtener().estado, E.PROPUESTA);
  assert.deepEqual(k.enviados, [], 'nada se envía sin confirmar');
  await k.c.confirmar({ enviarReal: true });
  assert.deepEqual(k.enviados, ['adelante']);
  assert.equal(k.c.obtener().estado, E.CONFIRMADO);
  await k.avanzar(800);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  assert.equal(k.c.obtener().estado, E.DESARMADO);
});

test('modo local: confirma y simula sin red', async () => {
  const k = crear();
  k.proponer(ok()); await k.c.confirmar({ enviarReal: false }); await k.avanzar(500);
  assert.deepEqual(k.enviados, []);
  assert.deepEqual(k.eventos.filter(e => e.tipo === 'simulado').map(e => e.clave), ['adelante', 'detener']);
});

test('una sola orden por confirmación: confirmar dos veces no repite', async () => {
  const k = crear();
  k.proponer(ok()); await k.c.confirmar({ enviarReal: true }); await k.c.confirmar({ enviarReal: true });
  assert.deepEqual(k.enviados, ['adelante']);
});

test('la propuesta vence si no se confirma', async () => {
  const k = crear();
  k.proponer(ok()); await k.avanzar(20001);
  assert.equal(k.c.obtener().estado, E.DESARMADO);
  assert.equal(await k.c.confirmar({ enviarReal: true }), false);
  assert.deepEqual(k.enviados, []);
});

test('cancelar invalida la propuesta', async () => {
  const k = crear();
  k.proponer(ok()); k.c.cancelar('usuario');
  assert.equal(await k.c.confirmar({ enviarReal: true }), false);
  assert.deepEqual(k.enviados, []);
});

test('DETENER directo cancela el pulso y la propuesta, sin IA', async () => {
  const k = crear();
  k.proponer(ok({ duracion_ms: 1000 })); await k.c.confirmar({ enviarReal: true });
  await k.c.detener('botón DETENER', { enviarReal: true });
  await k.avanzar(1000);
  assert.deepEqual(k.enviados, ['adelante', 'detener'], 'el DETENER del pulso ya no se manda otra vez');
});

test('respuesta de IA vieja se descarta', () => {
  const k = crear();
  k.c.grabar(); const g1 = k.c.interpretando(); k.c.cancelar('nuevo intento');
  k.c.grabar(); const g2 = k.c.interpretando();
  assert.equal(k.c.recibir(ok(), g1), null);
  assert.ok(k.c.recibir(ok(), g2));
});

test('error HTTP al confirmar: ERROR, STOP de seguridad y rearme manual', async () => {
  const k = crear({ falla: c => c === 'adelante' });
  k.proponer(ok()); await k.c.confirmar({ enviarReal: true }); await flush();
  assert.equal(k.c.obtener().estado, E.ERROR);
  assert.ok(k.enviados.includes('detener'));
  assert.equal(k.c.grabar(), false, 'en ERROR no se puede grabar');
  k.c.reiniciar(); assert.equal(k.c.grabar(), true);
});

test('falla de IA (429/timeout) desde la app: ERROR sin enviar movimientos', () => {
  const k = crear();
  k.c.grabar(); k.c.interpretando(); k.c.fallar('cuota agotada');
  assert.equal(k.c.obtener().estado, E.ERROR);
  assert.deepEqual(k.enviados, []);
});

test('código válido pero ausente del catálogo cargado: rechazo', () => {
  const k = crear();
  assert.equal(k.proponer(ok({ codigo: 'GIRAR_DERECHA' })), null);
  assert.equal(k.c.obtener().estado, E.DESARMADO);
});

test('un movimiento a la vez: nueva orden durante otra manda DETENER antes', async () => {
  const k = crear();
  k.proponer(ok({ duracion_ms: 1000 })); await k.c.confirmar({ enviarReal: true });
  assert.equal(k.c.grabar(), false, 'no se graba mientras se ejecuta el pulso');
});
