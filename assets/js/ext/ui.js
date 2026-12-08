// Interfaz: SOLO esta capa toca el DOM. Todo texto remoto entra con textContent (nunca innerHTML).
const $ = id => document.getElementById(id);
const fmt = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : '—');

export function chip(id, estado, texto) {
  const el = $(id);
  if (!el) return;                                  // pastilla que no existe en esta página
  el.dataset.estado = estado;                       // ok | mal | aviso | inactivo
  el.querySelector('.valor').textContent = texto;
}

export function estadoControlador({ estado, activo, requiereNeutral }, etiqueta) {
  const e = $('estado-ctrl');
  e.dataset.estado = estado; e.textContent = estado;
  $('ctrl-activo').textContent = activo ? etiqueta(activo) : '—';
  $('ctrl-neutral').textContent = requiereNeutral ? 'sí, vuelve a neutral' : 'no';
}

export const texto = (id, t) => { $(id).textContent = t; };
export const http = (t, ok) => { const e = $('cmd-http'); e.textContent = t; e.dataset.ok = ok === undefined ? '' : String(ok); };
export const evento = (t, ok) => { const e = $('cmd-evento'); e.textContent = t; e.dataset.ok = ok === undefined ? '' : String(ok); };
export const habilitar = (id, si) => { $(id).disabled = !si; };
export const marcar = (id, v) => { $(id).checked = v; };

// Lecturas en vivo
export function lecturas({ o, lin, vertical, origen }) {
  texto('l-alpha', fmt(o?.alpha)); texto('l-beta', fmt(o?.beta)); texto('l-gamma', fmt(o?.gamma));
  texto('l-ax', fmt(lin?.x, 2)); texto('l-ay', fmt(lin?.y, 2)); texto('l-az', fmt(lin?.z, 2));
  texto('l-vert', fmt(vertical, 2));
  texto('l-origen', origen ?? '—');
}

// Teléfono, brújula relativa y nivel de burbuja
export function visual(rel, cfgOri) {
  const tel = $('telefono');
  const r = rel ?? { dAlpha: 0, dBeta: 0, dGamma: 0 };
  tel.style.transform = `rotateX(${(-r.dBeta).toFixed(1)}deg) rotateY(${r.dGamma.toFixed(1)}deg) rotateZ(${(-r.dAlpha).toFixed(1)}deg)`;
  $('aguja').setAttribute('transform', `rotate(${(-r.dAlpha).toFixed(1)} 60 60)`);
  texto('v-alpha', rel ? `${fmt(r.dAlpha, 0)}°` : '—');
  const escala = 40 / 45;                                   // 45° = borde del nivel
  const x = Math.max(-40, Math.min(40, r.dGamma * escala)), y = Math.max(-40, Math.min(40, r.dBeta * escala));
  $('burbuja').setAttribute('cx', (60 + x).toFixed(1)); $('burbuja').setAttribute('cy', (60 + y).toFixed(1));
  $('zona-orugas').setAttribute('r', (cfgOri.zonaOrugas * escala).toFixed(1));
  texto('v-beta', rel ? `${fmt(-r.dBeta, 0)}°` : '—'); texto('v-gamma', rel ? `${fmt(r.dGamma, 0)}°` : '—');
  // sector de la zona muerta de la cabina
  const z = cfgOri.zonaCabina * Math.PI / 180, R = 52;
  const p = a => `${(60 + R * Math.sin(a)).toFixed(1)} ${(60 - R * Math.cos(a)).toFixed(1)}`;
  $('zona-cabina').setAttribute('d', `M60 60 L${p(-z)} A${R} ${R} 0 0 1 ${p(z)} Z`);
}

export function gesto(t, activo) { const e = $('gesto'); e.textContent = t; e.dataset.activo = String(Boolean(activo)); }

const MAX = 120;
export function log(mensaje, nivel = 'info') {
  const cont = $('consola');
  const linea = document.createElement('div'); linea.className = `lin ${nivel}`;
  const h = document.createElement('time'); h.textContent = new Date().toLocaleTimeString('es-MX', { hour12: false });
  const t = document.createElement('span'); t.textContent = String(mensaje).slice(0, 400);
  linea.append(h, ' ', t); cont.append(linea);
  while (cont.childElementCount > MAX) cont.firstElementChild.remove();
  cont.scrollTop = cont.scrollHeight;
}

// La ventana de acceso (acceso.js) pinta el botón y los datos; aquí solo se marca la página.
export function sesion(usuario) {
  document.body.dataset.sesion = usuario ? 'si' : 'no';
}

export function accesorios({ luz, silencio }) {
  const t = `${luz ? 'encendida' : 'apagada'} · sonido ${silencio ? 'silenciado' : 'activo'}`;
  texto('estado-luz', t);
  if (document.getElementById('g-estado-luz')) texto('g-estado-luz', t);   // página Gestos
}

export function modo(m, simulador) {
  for (const b of document.querySelectorAll('button[data-modo]')) b.setAttribute('aria-pressed', String(b.dataset.modo === m));
  document.body.dataset.modo = m;
  document.body.dataset.simulador = String(simulador);
}

export function presionado(si) { $('btn-mantener').dataset.presionado = String(si); }
