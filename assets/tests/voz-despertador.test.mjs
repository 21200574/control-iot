import test from 'node:test';
import assert from 'node:assert/strict';
import { crearDespertador, buscarNombre, esParada, clasificarRespuesta, normalizarTexto, ESTADOS_DESP } from '../js/entradas/voz/despertador.js';

function reloj() {
  let t = 0, id = 0; const tareas = new Map();
  return {
    programar: (fn, ms) => { tareas.set(++id, { fn, en: t + ms }); return id; },
    cancelar: i => tareas.delete(i),
    avanzar(ms) {
      t += ms;
      for (const [i, x] of [...tareas].sort((a, b) => a[1].en - b[1].en)) if (x.en <= t && tareas.has(i)) { tareas.delete(i); x.fn(); }
    },
  };
}

function armar(extra = {}) {
  const r = reloj(); const ev = [];
  const d = crearDespertador({
    nombres: () => ['Titán'], programar: r.programar, cancelar: r.cancelar,
    onOrden: t => ev.push(['orden', t]), onSinOrden: () => ev.push(['sin']), onParada: t => ev.push(['alto', t]),
    onRespuesta: (c, t) => ev.push(['resp', c, t]), onNombre: () => ev.push(['nombre']), ...extra,
  });
  d.encender();
  return { d, r, ev };
}

test('normaliza acentos y signos', () => {
  assert.equal(normalizarTexto('¡Titán, AVANZA!'), 'titan avanza');
});

test('buscarNombre devuelve lo que sigue al nombre y tolera una letra', () => {
  assert.equal(buscarNombre('Titán mueve el carrito a la izquierda', ['titán']), 'mueve el carrito a la izquierda');
  assert.equal(buscarNombre('oye titam avanza', ['titan']), 'avanza');
  assert.equal(buscarNombre('hola cómo estás', ['titan']), null);
  assert.equal(buscarNombre('titanio avanza', ['titan']), null);
});

test('parada de emergencia sin nombre', () => {
  for (const t of ['alto', 'detente', 'Para', 'stop', 'frena ya']) assert.ok(esParada(t), t);
  for (const t of ['gira para la izquierda', 'no te detengas', 'avanza']) assert.ok(!esParada(t), t);
});

test('clasifica sí / no / otro', () => {
  assert.equal(clasificarRespuesta('Sí, hazlo'), 'si');
  assert.equal(clasificarRespuesta('no'), 'no');
  assert.equal(clasificarRespuesta('mejor gira a la derecha'), 'otro');
});

test('sin el nombre no se toma ninguna orden', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'avanza un poco', final: true }]);
  r.avanzar(5000);
  assert.deepEqual(ev, []);
  assert.equal(d.estado(), ESTADOS_DESP.DORMIDO);
});

test('nombre + orden en la misma frase: se entrega tras 2 s de silencio', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'Titán mueve el carrito', final: false }]);
  r.avanzar(1500);
  d.alimentar([{ texto: 'Titán mueve el carrito a la izquierda', final: true }]);
  r.avanzar(1900);
  assert.deepEqual(ev, [['nombre']]);
  r.avanzar(200);
  assert.deepEqual(ev.at(-1), ['orden', 'mueve el carrito a la izquierda']);
  assert.equal(d.estado(), ESTADOS_DESP.OCUPADO);
});

test('nombre solo y luego la orden en otra frase', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'Titán', final: true }]);
  r.avanzar(3000);
  d.alimentar([{ texto: 'Titán', final: true }, { texto: 'sube la pala', final: true }]);
  r.avanzar(2000);
  assert.deepEqual(ev.at(-1), ['orden', 'sube la pala']);
});

test('nombre sin orden: vuelve a esperar', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'titan', final: true }]);
  r.avanzar(5900);
  assert.deepEqual(ev, [['nombre']]);
  r.avanzar(100);
  assert.deepEqual(ev.at(-1), ['sin']);
});

test('la orden sobrevive al reinicio del reconocedor', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'titan gira la cabina', final: true }]);
  d.nuevaSesion();
  d.alimentar([{ texto: 'a la derecha', final: true }]);
  r.avanzar(2000);
  assert.deepEqual(ev.at(-1), ['orden', 'gira la cabina a la derecha']);
});

test('tras una orden no se vuelve a disparar con lo ya oído', () => {
  const { d, r, ev } = armar();
  const lista = [{ texto: 'titan avanza', final: true }];
  d.alimentar(lista); r.avanzar(2000);
  d.dormir();
  d.alimentar(lista); r.avanzar(5000);
  assert.equal(ev.filter(e => e[0] === 'orden').length, 1);
  d.alimentar([...lista, { texto: 'titan retrocede', final: true }]); r.avanzar(2000);
  assert.deepEqual(ev.at(-1), ['orden', 'retrocede']);
});

test('«alto» detiene en cualquier momento, incluso tomando una orden', () => {
  const { d, ev } = armar();
  d.alimentar([{ texto: 'titan avanza', final: false }]);
  d.alimentar([{ texto: 'titan avanza alto', final: false }]);
  assert.deepEqual(ev.at(-1), ['alto', 'titan avanza alto']);
  assert.equal(d.estado(), ESTADOS_DESP.OCUPADO);
});

test('respuesta sí/no sin decir el nombre', () => {
  const { d, r, ev } = armar();
  d.alimentar([{ texto: 'titan avanza', final: true }]); r.avanzar(2000);
  d.esperarRespuesta();
  d.alimentar([{ texto: 'titan avanza', final: true }, { texto: 'sí', final: true }]);
  r.avanzar(2000);
  assert.deepEqual(ev.at(-1), ['resp', 'si', 'sí']);
});

test('apagado o pensando ignora todo', () => {
  const { d, r, ev } = armar();
  d.ocupar();
  d.alimentar([{ texto: 'titan avanza', final: true }]); r.avanzar(3000);
  d.apagar();
  d.alimentar([{ texto: 'alto', final: true }]);
  assert.deepEqual(ev, []);
});
