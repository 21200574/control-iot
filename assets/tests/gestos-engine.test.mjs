import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_GESTOS as CONFIG } from '../js/entradas/gestos/config-gestos.js';
import { clasificarMano, calibrar, medidas, valido, ambosPunos } from '../js/entradas/gestos/gesture-engine.js';
import { mano } from './landmarks-sinteticos.mjs';

const cfg = { ...CONFIG.GESTOS, espejo: true };
const D = (i, m, a, me) => ({ indice: i, medio: m, anular: a, menique: me });
const cl = (lm, lado = 'izquierda') => clasificarMano(lm, lado, cfg, null, null, 1).gesto;

test('landmarks y lateralidad inválidos son ambiguos', () => {
  assert.equal(valido(mano()), true);
  assert.equal(cl([]), 'ambiguo');
  assert.equal(cl(mano(), 'centro'), 'ambiguo');
  const roto = mano(); roto[3] = { x: NaN, y: 0, z: 0 };
  assert.equal(cl(roto), 'ambiguo');
});

test('se cuentan los dedos: 1, 2, 3, mano abierta y puño (ambas manos)', () => {
  for (const lado of ['izquierda', 'derecha']) {
    assert.equal(cl(mano({ extendidos: D(true, false, false, false) }), lado), 'uno');
    assert.equal(cl(mano({ extendidos: D(true, true, false, false) }), lado), 'dos');
    assert.equal(cl(mano({ extendidos: D(true, true, true, false) }), lado), 'tres');
    assert.equal(cl(mano(), lado), 'abierta');
    assert.equal(cl(mano({ extendidos: D(false, false, false, false), pulgar: false }), lado), 'puno');
  }
});

test('no importa qué dedos exactos ni la orientación de la mano', () => {
  assert.equal(cl(mano({ extendidos: D(false, false, false, true) })), 'uno');     // solo el meñique
  assert.equal(cl(mano({ extendidos: D(true, false, false, true) })), 'dos');
  assert.equal(cl(mano({ extendidos: D(true, true, false, false), roll: 60 })), 'dos');
  assert.equal(cl(mano({ roll: -90 })), 'abierta');
});

test('el pulgar no cuenta (pulgar arriba = puño)', () => {
  assert.equal(cl(mano({ extendidos: D(false, false, false, false), pulgar: true })), 'puno');
});

test('mano demasiado lejos es ambigua', () => {
  assert.equal(cl(mano({ escala: 0.1 })), 'ambiguo');
});

test('calibrar comprueba que se vean los 4 dedos con la mano abierta', () => {
  assert.equal(calibrar(mano(), cfg, 1).extendidos, 4);
  assert.equal(calibrar(mano({ escala: 0.1 }), cfg, 1), null);
});

test('ambos puños', () => {
  assert.equal(ambosPunos({ gesto: 'puno' }, { gesto: 'puno' }), true);
  assert.equal(ambosPunos({ gesto: 'puno' }, { gesto: 'uno' }), false);
  assert.equal(ambosPunos(null, { gesto: 'puno' }), false);
});

test('medidas: palma, inclinación 0→9 y distancia 4–8 normalizada', () => {
  const m = medidas(mano(), cfg, 4 / 3);
  assert.equal(m.extendidos, 4);
  assert.ok(Math.abs(m.inclinacion) < 1);
  assert.ok(Number.isFinite(m.pinza));
});
