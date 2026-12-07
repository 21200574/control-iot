import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_GIRO as CONFIG } from '../js/entradas/giro/config-giro.js';
import { crearControlador, ESTADOS } from '../js/entradas/giro/command-controller.js';

const flush = () => new Promise(r => setImmediate(r));

function armar({ falla = null, manual = false, local = false } = {}) {
  const enviados = [], comandos = [], pend = [], timers = [];
  const c = crearControlador({
    config: structuredClone(CONFIG),
    enviar: clave => {
      enviados.push(clave);
      if (manual) return new Promise((ok, no) => pend.push({ clave, ok, no }));
      if (falla && falla(clave)) return Promise.reject(new Error('HTTP 503'));
      return Promise.resolve({ mensaje: 'ok' });
    },
    onComando: x => comandos.push(x),
    programar: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    cancelar: id => { if (timers[id - 1]) timers[id - 1].fn = () => {}; },
  });
  if (local) c.iniciarLocal(); else c.armar();
  let t = 0;
  const mantener = async (orientacion, ms, extra = {}) => {
    for (let i = 0; i < Math.ceil(ms / 20); i++) { t += 20; c.actualizar({ t, valido: true, orientacion, ...extra }); await flush(); }
  };
  const sacudir = async dir => { t += 20; c.actualizar({ t, valido: true, orientacion: null, sacudida: { evento: dir, enCurso: true } }); await flush(); };
  const correrTimers = async () => { while (timers.length) { const x = timers.shift(); x.fn(); await flush(); } };
  return { c, enviados, comandos, pend, mantener, sacudir, correrTimers, timers };
}

test('sin mantener la habilitación no se envía nada', async () => {
  const k = armar(); k.c.desarmar('suelta');
  await k.mantener('adelante', 1000);
  assert.deepEqual(k.enviados, []);
});

test('modo local simula y no usa la red', async () => {
  const k = armar({ local: true });
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  assert.deepEqual(k.enviados, []);
  assert.ok(k.comandos.some(x => x.tipo === 'simulado' && x.clave === 'adelante'));
});

test('exige neutral antes de aceptar movimientos', async () => {
  const k = armar();
  await k.mantener('adelante', 1000);
  assert.deepEqual(k.enviados, []);
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  assert.deepEqual(k.enviados, ['adelante']);
});

test('una inclinación sostenida = una sola solicitud (sin ráfagas); neutral = DETENER', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 3000); await k.mantener(null, 400);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('estabilidad de 250 ms', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('derecha', 200); await k.mantener(null, 400);
  assert.deepEqual(k.enviados, []);
});

test('cambio de dirección: orugas → cabina envía DETENER antes', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 400); await k.mantener('cabina_izquierda', 400);
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'cabina_izquierda']);
});

test('conflicto = DETENER una sola vez', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 400); await k.mantener('conflicto', 2000);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('sacudida: DETENER del movimiento, pulso de pala y DETENER al segundo; luego exige neutral', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  await k.sacudir('arriba');
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'pala_subir']);
  assert.equal(k.timers[0].ms, 1000);
  await k.correrTimers();
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'pala_subir', 'detener']);
  await k.mantener('adelante', 1000);                            // sigue inclinado: no reanuda
  assert.equal(k.enviados.length, 4);
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  assert.equal(k.enviados.at(-1), 'adelante');
});

test('durante una sacudida en curso se suspende la orientación', async () => {
  const k = armar();
  await k.mantener(null, 300);
  await k.mantener('derecha', 600, { sacudida: { enCurso: true } });
  assert.deepEqual(k.enviados, []);
});

test('datos inválidos 200 ms = desarme con STOP', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  for (let i = 0; i < 12; i++) { k.c.actualizar({ t: 10000 + i * 20, valido: false, orientacion: 'invalido' }); await flush(); }
  assert.equal(k.c.obtener().estado, ESTADOS.DESARMADO);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('soltar la habilitación desarma y pide STOP', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('atras', 400);
  k.c.desarmar('habilitación suelta'); await flush();
  assert.deepEqual(k.enviados, ['atras', 'detener']);
  assert.equal(k.c.obtener().estado, ESTADOS.DESARMADO);
});

test('error HTTP: ERROR, intenta STOP, no reenvía y exige rearme', async () => {
  const k = armar({ falla: c => c === 'adelante' });
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  assert.equal(k.c.obtener().estado, ESTADOS.ERROR);
  assert.ok(k.enviados.includes('detener'));
  const n = k.enviados.length;
  await k.mantener('adelante', 1000);
  assert.equal(k.enviados.length, n);
  assert.equal(k.c.armar(), false);
  k.c.reiniciar(); assert.equal(k.c.armar(), true);
});

test('DETENER ignora respuestas tardías', async () => {
  const k = armar({ manual: true });
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  k.c.detener('botón'); await flush();
  k.pend[0].ok({}); await flush();
  assert.ok(k.comandos.some(x => x.tipo === 'ignorado' && x.clave === 'adelante'));
});

test('botones táctiles: luz se envía aunque no se mantenga la habilitación', async () => {
  const k = armar(); k.c.desarmar('suelta');
  await k.c.accion('luz', { simulado: false });
  assert.deepEqual(k.enviados, ['luz']);
});

test('botón mantenido: mueve mientras se presiona y no depende de los sensores', async () => {
  const k = armar();
  k.c.iniciarManual('cabina_izquierda'); await flush();
  assert.deepEqual(k.enviados, ['cabina_izquierda']);
  await k.mantener('adelante', 1000);                                 // el teléfono se mueve: se ignora
  for (let i = 0; i < 12; i++) { k.c.actualizar({ t: 90000 + i * 20, valido: false, orientacion: 'invalido' }); await flush(); }
  assert.deepEqual(k.enviados, ['cabina_izquierda']);
  assert.equal(k.c.obtener().estado, ESTADOS.ARMADO);
  k.c.desarmar('botón soltado'); await flush();                     // soltar = DETENER
  assert.deepEqual(k.enviados, ['cabina_izquierda', 'detener']);
});

test('botón mantenido con la habilitación de sensores presionada: al soltar DETENER y exige neutral', async () => {
  const k = armar();
  await k.mantener(null, 300); await k.mantener('adelante', 400);
  k.c.iniciarManual('pala_subir'); await flush();
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'pala_subir']);
  k.c.finManual(); await flush();
  assert.equal(k.enviados.at(-1), 'detener');
  await k.mantener('adelante', 800);
  assert.equal(k.enviados.at(-1), 'detener', 'no reanuda sin volver a neutral');
  assert.equal(k.c.obtener().estado, ESTADOS.ARMADO);
});
