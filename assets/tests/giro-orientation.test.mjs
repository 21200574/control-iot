import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_GIRO as CONFIG } from '../js/entradas/giro/config-giro.js';
import { normalizar, diferencia, calibrar, relativa, filtrar, clasificar, muestraValida, pantallaValida } from '../js/entradas/giro/orientation-engine.js';

const cfg = CONFIG.ORIENTACION;
const N = { alpha: 0, beta: 40, gamma: 0 };
const cl = (m, previo = null, neutral = N) => clasificar(relativa(m, neutral), cfg, previo).candidato;
const reposo = (alpha, beta, gamma, n = 10, ruido = 0) =>
  Array.from({ length: n }, (_, i) => ({ alpha: alpha + (i % 2 ? ruido : -ruido), beta, gamma }));

test('normalización circular y cruce 359°/0°', () => {
  assert.equal(normalizar(190), -170);
  assert.equal(normalizar(-180), 180);
  assert.equal(diferencia(359, 1), 2);
  assert.equal(diferencia(1, 359), -2);
});

test('calibración: promedia alpha cruzando 0° y rechaza movimiento o datos null', () => {
  const c = calibrar([{ alpha: 358, beta: 40, gamma: 1 }, { alpha: 2, beta: 40, gamma: -1 }], 3);
  assert.ok(Math.abs(diferencia(c.alpha, 0)) < 0.01);
  assert.equal(calibrar(reposo(10, 40, 0, 10, 8), 3), null);           // se movió al calibrar
  assert.equal(calibrar([{ alpha: null, beta: 40, gamma: 0 }]), null);
  assert.equal(calibrar([]), null);
});

test('neutral y zona muerta (10° orugas, 10° cabina)', () => {
  assert.equal(cl({ alpha: 0, beta: 40, gamma: 0 }), null);
  assert.equal(cl({ alpha: 8, beta: 33, gamma: 8 }), null);
});

test('inclinar delante/atrás = AVANZAR/RETROCEDER (beta)', () => {
  assert.equal(cl({ alpha: 0, beta: 25, gamma: 0 }), 'adelante');
  assert.equal(cl({ alpha: 0, beta: 55, gamma: 0 }), 'atras');
});

test('inclinar a los lados = orugas (gamma)', () => {
  assert.equal(cl({ alpha: 0, beta: 40, gamma: 15 }), 'derecha');
  assert.equal(cl({ alpha: 0, beta: 40, gamma: -15 }), 'izquierda');
});

test('rotar en horizontal = cabina (alpha), también cruzando 0°', () => {
  assert.equal(cl({ alpha: 20, beta: 40, gamma: 0 }), 'cabina_izquierda');
  assert.equal(cl({ alpha: 340, beta: 40, gamma: 0 }), 'cabina_derecha');
  const n = { alpha: 355, beta: 40, gamma: 0 };
  assert.equal(cl({ alpha: 12, beta: 40, gamma: 0 }, null, n), 'cabina_izquierda');   // 355° → 12° = +17°
  assert.equal(cl({ alpha: 2, beta: 40, gamma: 0 }, null, n), null);                  // +7° < 10°
});

test('histéresis: conserva el movimiento entre el umbral de salida y el de entrada', () => {
  const m = { alpha: 0, beta: 32, gamma: 0 };       // 8° hacia delante
  assert.equal(cl(m), null);
  assert.equal(cl(m, 'adelante'), 'adelante');
  assert.equal(cl({ alpha: 0, beta: 35, gamma: 0 }, 'adelante'), null);   // 5° < 6°
});

test('conflicto: dos ejes a la vez', () => {
  assert.equal(cl({ alpha: 0, beta: 25, gamma: 15 }), 'conflicto');
});

test('signos configurables para validar con el teléfono real', () => {
  const inv = { ...cfg, signoBeta: -1 };
  assert.equal(clasificar(relativa({ alpha: 0, beta: 25, gamma: 0 }, N), inv).candidato, 'atras');
});

test('datos inválidos, pantalla girada y filtro de ruido', () => {
  assert.equal(muestraValida({ alpha: null, beta: 1, gamma: 1 }), false);
  assert.equal(clasificar(relativa({ alpha: null, beta: 1, gamma: 1 }, N), cfg).candidato, 'invalido');
  assert.equal(pantallaValida(0), true);
  assert.equal(pantallaValida(90), false);
  assert.equal(pantallaValida(-90), false);
  // un pico aislado de ruido no saca de neutral con el filtro
  let f = filtrar(null, { dAlpha: 0, dBeta: 0, dGamma: 0 }, 0.25);
  f = filtrar(f, { dAlpha: 0, dBeta: -20, dGamma: 0 }, 0.25);
  assert.equal(clasificar(f, cfg).candidato, null);
  // el filtro de alpha no salta al cruzar ±180
  const a = filtrar({ dAlpha: 179, dBeta: 0, dGamma: 0 }, { dAlpha: -179, dBeta: 0, dGamma: 0 }, 0.5);
  assert.ok(Math.abs(Math.abs(a.dAlpha) - 180) < 0.01);
});
