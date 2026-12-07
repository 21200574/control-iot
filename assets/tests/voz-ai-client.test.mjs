import test from 'node:test';
import assert from 'node:assert/strict';
import { crearClienteIA } from '../js/entradas/voz/ai-client.js';

const cliente = (respuesta, timeoutMs = 1000) => {
  const llamadas = [];
  const c = crearClienteIA({
    base: 'https://x', ruta: '/voice/interpret', rutaSalud: '/voice/salud', timeoutMs, token: () => 'tok',
    fetchFn: async (url, op) => { llamadas.push({ url, op }); return respuesta(op); },
  });
  return { c, llamadas };
};
const res = (status, cuerpo) => ({ ok: status < 400, status, json: async () => { if (cuerpo === undefined) throw new Error('x'); return cuerpo; } });

test('envía FormData con proveedor, audio y token; sin Content-Type manual', async () => {
  const { c, llamadas } = cliente(() => res(200, { valido: true, transcripcion: 'avanza', codigo: 'AVANZAR', duracion_ms: 500 }));
  const r = await c.interpretar({ audio: { blob: new Blob(['abc'], { type: 'audio/webm' }), mime: 'audio/webm', duracionMs: 1500 }, proveedor: 'gemini' });
  assert.equal(r.propuesta.codigo, 'AVANZAR');
  const op = llamadas[0].op;
  assert.equal(op.method, 'POST');
  assert.equal(op.headers.Authorization, 'Bearer tok');
  assert.equal(op.headers['Content-Type'], undefined);
  assert.equal(op.body.get('proveedor'), 'gemini');
  assert.equal(op.body.get('duracion_ms'), '1500');
  assert.ok(op.body.get('audio'));
});

test('429 = cuota; 504 = timeout; 502/JSON roto = json; 401 = auth', async () => {
  for (const [st, cuerpo, tipo] of [[429, { detail: 'cuota' }, 'cuota'], [504, { detail: 't' }, 'timeout'], [502, { detail: 'j' }, 'json'], [401, { detail: 'a' }, 'auth'], [200, undefined, 'json'], [200, [1], 'json']]) {
    const { c } = cliente(() => res(st, cuerpo));
    await assert.rejects(c.interpretar({ texto: 'avanza', proveedor: 'groq' }), e => e.tipo === tipo, `${st} → ${tipo}`);
  }
});

test('timeout del navegador aborta la petición', async () => {
  const { c } = cliente(op => new Promise((_, no) => op.signal.addEventListener('abort', () => no(Object.assign(new Error('a'), { name: 'AbortError' })))), 30);
  await assert.rejects(c.interpretar({ texto: 'avanza', proveedor: 'groq' }), e => e.tipo === 'timeout');
});
