import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_GESTOS as CONFIG } from '../js/entradas/gestos/config-gestos.js';
import { crearControlador, ESTADOS } from '../js/entradas/gestos/command-controller.js';

const G = (mano, gesto, ambiguo = false) => ({ mano, gesto, ambiguo });
const IZQ = g => G('izquierda', g), DER = g => G('derecha', g);
const flush = () => new Promise(r => setImmediate(r));

function armar({ falla = null, manual = false } = {}) {
  const enviados = [], comandos = [], pend = [];
  const cfg = structuredClone(CONFIG);
  const c = crearControlador({
    config: cfg,
    enviar: clave => {
      enviados.push(clave);
      if (manual) return new Promise((ok, no) => pend.push({ clave, ok, no }));
      if (falla && falla(clave)) return Promise.reject(new Error('HTTP 503'));
      return Promise.resolve({ mensaje: 'ok' });
    },
    onComando: x => comandos.push(x),
  });
  let t = 0;
  // Mantiene el frame `ms` milisegundos a ~30 FPS
  const mantener = async (izq, der, ms) => { for (let i = 0; i < Math.ceil(ms / 33); i++) { t += 33; c.actualizar({ t, izquierda: izq, derecha: der }); await flush(); } };
  return { c, enviados, comandos, pend, mantener, reloj: () => t };
}

test('DESARMADO no procesa gestos ni envía nada', async () => {
  const k = armar();
  await k.mantener(IZQ('uno'), null, 1000);
  assert.deepEqual(k.enviados, []);
  assert.equal(k.c.obtener().estado, ESTADOS.DESARMADO);
});

test('modo local: confirma a los 250 ms, simula y no usa la red', async () => {
  const k = armar(); k.c.iniciarLocal();
  await k.mantener(null, null, 300);                      // sale del bloqueo inicial (reposo estable)
  await k.mantener(IZQ('uno'), null, 150);
  assert.equal(k.comandos.length, 0, 'antes de 250 ms no se confirma');
  await k.mantener(IZQ('uno'), null, 400);
  assert.deepEqual(k.comandos.map(x => [x.tipo, x.clave]), [['simulado', 'adelante']]);
  assert.deepEqual(k.enviados, []);
});

test('ARMADO: un gesto sostenido produce UNA sola solicitud (sin ráfagas)', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 3000);       // ~90 fotogramas
  assert.deepEqual(k.enviados, ['adelante']);
});

test('un gesto que dura menos de 250 ms no envía (filtro de estabilidad)', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('abierta'), null, 200);
  await k.mantener(null, null, 400);
  assert.deepEqual(k.enviados, []);
});

test('reposo estable envía DETENER una sola vez', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('puno'), null, 800);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('cambio de dirección en la misma familia: solo el nuevo comando', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('tres'), null, 400);
  assert.deepEqual(k.enviados, ['adelante', 'izquierda']);
});

test('cambio de familia (cuerpo → mecanismo): DETENER antes del nuevo comando', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('puno'), DER('abierta'), 400);   // suelta la izquierda y abre la derecha
  assert.ok(k.enviados.includes('pala_abrir'));
  assert.ok(k.enviados.indexOf('detener') < k.enviados.indexOf('pala_abrir'));
});

test('pérdida de la mano que manda durante 200 ms = DETENER, y no se reanuda sola', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(null, null, 150);
  assert.deepEqual(k.enviados, ['adelante'], 'a los 150 ms aún no detiene');
  await k.mantener(null, null, 200);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  // la mano vuelve con el MISMO gesto sin pasar por reposo estable: se ignora
  await k.mantener(IZQ('uno'), null, 1500);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  // tras un reposo estable sí acepta un gesto nuevo
  await k.mantener(IZQ('puno'), null, 400);
  await k.mantener(IZQ('uno'), null, 400);
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'adelante']);
});

test('gesto ambiguo de la mano activa durante 200 ms = DETENER', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(G('izquierda', 'ambiguo', true), null, 300);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('ambos puños: DETENER inmediato, sin esperar 250 ms', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(DER('puno'), null, 0);
  k.c.actualizar({ t: k.reloj() + 33, izquierda: IZQ('puno'), derecha: DER('puno') });
  await flush();
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('conflicto: las dos manos piden movimiento = DETENER', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('uno'), DER('tres'), 100);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});

test('error HTTP: pasa a ERROR, intenta STOP, no reenvía y exige rearme', async () => {
  const k = armar({ falla: clave => clave === 'adelante' }); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  assert.equal(k.c.obtener().estado, ESTADOS.ERROR);
  assert.ok(k.enviados.includes('detener'), 'intenta STOP por REST');
  const n = k.enviados.length;
  await k.mantener(IZQ('uno'), null, 2000);
  assert.equal(k.enviados.length, n, 'en ERROR no se envía nada');
  k.c.reiniciar();
  assert.equal(k.c.obtener().estado, ESTADOS.DESARMADO);
  await k.mantener(IZQ('uno'), null, 1000);
  assert.equal(k.enviados.length, n, 'tras el rearme no se reproducen comandos');
});

test('DETENER descarta la respuesta tardía de una solicitud anterior', async () => {
  const k = armar({ manual: true }); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  assert.equal(k.pend.length, 1);                              // «adelante» sigue en vuelo
  k.c.detener('botón DETENER');                                // STOP prioritario, sin esperar
  await flush();
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  k.pend[0].ok({ mensaje: 'tarde' }); await flush();
  assert.ok(k.comandos.some(x => x.tipo === 'ignorado' && x.clave === 'adelante'));
  k.pend[1].ok({ mensaje: 'ok' }); await flush();
  assert.equal(k.c.obtener().activo, null);
});

test('desarmar (cámara cerrada / página oculta) pide STOP si había movimiento', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  k.c.desarmar('cámara cerrada'); await flush();
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  assert.equal(k.c.obtener().estado, ESTADOS.DESARMADO);
});

test('falla externa (WSS caído) desarma y exige rearme manual', async () => {
  const k = armar(); k.c.armar();
  k.c.fallar('WSS no disponible');
  assert.equal(k.c.obtener().estado, ESTADOS.ERROR);
  assert.equal(k.c.armar(), false);                            // no se puede armar sin rearme
  k.c.reiniciar();
  assert.equal(k.c.armar(), true);
});

test('conflicto o pérdida sostenidos durante segundos: un único DETENER (sin ráfagas)', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('uno'), DER('tres'), 2000);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
  const k2 = armar({ manual: true }); k2.c.armar();
  await k2.mantener(null, null, 300);
  await k2.mantener(IZQ('uno'), null, 400);
  k2.pend[0].ok({}); await flush();                       // «adelante» aceptado
  await k2.mantener(null, null, 3000);                    // se pierde la mano y el DETENER queda en vuelo
  assert.deepEqual(k2.enviados, ['adelante', 'detener']);
});

test('las dos manos con el mismo gesto: luz, silencio y demo (una sola vez por gesto)', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), DER('uno'), 1500);
  assert.deepEqual(k.enviados, ['luz'], 'luz una sola vez aunque se sostenga');
  await k.mantener(IZQ('puno'), DER('puno'), 0);
  await k.mantener(null, null, 400);
  await k.mantener(IZQ('dos'), DER('dos'), 600);
  await k.mantener(null, null, 400);
  await k.mantener(IZQ('abierta'), DER('abierta'), 600);
  assert.deepEqual(k.enviados, ['luz', 'silencio', 'demo']);
  // repetir la luz exige cambiar de gesto
  await k.mantener(null, null, 400);
  await k.mantener(IZQ('uno'), DER('uno'), 600);
  assert.deepEqual(k.enviados, ['luz', 'silencio', 'demo', 'luz']);
});

test('combo con un movimiento activo: DETENER antes de la acción', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('uno'), DER('uno'), 600);
  assert.deepEqual(k.enviados, ['adelante', 'detener', 'luz']);
});

test('dos manos con gestos distintos sigue siendo conflicto', async () => {
  const k = armar(); k.c.armar();
  await k.mantener(null, null, 300);
  await k.mantener(IZQ('uno'), null, 400);
  await k.mantener(IZQ('uno'), DER('tres'), 600);
  assert.deepEqual(k.enviados, ['adelante', 'detener']);
});
