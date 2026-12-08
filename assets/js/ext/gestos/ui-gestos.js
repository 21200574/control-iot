// Interfaz de la página Gestos (copiada de Control Gestual 5.1, ids con prefijo g-).
// SOLO esta capa toca el DOM de la página. Todo texto remoto entra con textContent (nunca innerHTML).
const $ = id => document.getElementById(id);

export const estadoControlador = (estado, activo, candidato, bloqueado) => {
  const e = $('g-estado-ctrl');
  e.dataset.estado = estado;
  e.textContent = estado;
  $('g-ctrl-activo').textContent = activo ?? '—';
  $('g-ctrl-candidato').textContent = candidato ?? '—';
  $('g-ctrl-bloqueo').textContent = bloqueado ? 'sí (vuelve a reposo)' : 'no';
};

export const gesto = (mano, texto, extra = '') => {
  $(`g-gesto-${mano}`).textContent = texto;
  $(`g-medida-${mano}`).textContent = extra;
};
export const comando = texto => { $('g-cmd-solicitado').textContent = texto; };
export const http = (texto, ok) => { const e = $('g-cmd-http'); e.textContent = texto; e.dataset.ok = ok === undefined ? '' : String(ok); };
export const evento = (texto, coincide) => { const e = $('g-cmd-evento'); e.textContent = texto; e.dataset.ok = coincide === undefined ? '' : String(coincide); };

export function mensajeCamara(texto, error = false) {
  const e = $('g-cam-msg');
  e.textContent = texto; e.hidden = !texto; e.dataset.error = String(error);
}

export function habilitar(id, si) { $(id).disabled = !si; }
export function marcar(id, valor) { $(id).checked = valor; }

// Dibujo de referencia de una mano (SVG creado con createElementNS, sin innerHTML).
const SVG = 'http://www.w3.org/2000/svg';
const LEVANTADOS = { uno: 1, dos: 2, tres: 3, abierta: 4, puno: 0 };

function svg(tag, attrs) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function dibujoMano(dedos, x0 = 0) {
  const g = svg('g', { transform: `translate(${x0} 0)` });
  // dedos: índice, medio, anular, meñique (de izquierda a derecha en el dibujo)
  const xs = [10, 18, 26, 34], largos = [22, 25, 23, 18];
  xs.forEach((x, i) => {
    const arriba = i < dedos;
    const alto = arriba ? largos[i] : 7;
    g.append(svg('rect', { x: x - 3.5, y: 30 - alto, width: 7, height: alto + 6, rx: 3.5, class: arriba ? 'dedo on' : 'dedo' }));
  });
  g.append(svg('rect', { x: 5, y: 26, width: 34, height: 22, rx: 8, class: 'palma' }));       // palma
  g.append(svg('rect', { x: 0, y: dedos === 4 ? 24 : 32, width: 8, height: dedos === 4 ? 16 : 12, rx: 4,
    transform: dedos === 4 ? 'rotate(-30 4 34)' : '', class: dedos === 4 ? 'dedo on' : 'dedo' }));  // pulgar
  return g;
}

// clave: 'uno' | 'dos' | 'tres' | 'abierta' | 'puno', o 'par_<gesto>' para las dos manos.
export function iconoGesto(clave) {
  const doble = clave.startsWith('par_');
  const n = LEVANTADOS[doble ? clave.slice(4) : clave] ?? 0;
  const el = svg('svg', { viewBox: doble ? '0 0 92 52' : '0 0 44 52', class: 'icono-gesto', 'aria-hidden': 'true', focusable: 'false' });
  if (doble) el.append(dibujoMano(n, 0), dibujoMano(n, 48));
  else el.append(dibujoMano(n));
  return el;
}

export function leyenda(filas) {
  const cuerpo = $('g-leyenda-cuerpo');
  cuerpo.replaceChildren();
  for (const [clave, nombre, izq, der] of filas) {
    const tr = document.createElement('tr');
    tr.dataset.gesto = clave;
    const th = document.createElement('th');
    th.scope = 'row';
    const caja = document.createElement('span');
    caja.className = 'gesto-celda';
    const txt = document.createElement('span');
    txt.textContent = nombre;
    caja.append(iconoGesto(clave), txt);
    th.append(caja);
    tr.append(th);
    if (der === undefined) {                                   // gesto de las dos manos: una sola celda
      const td = document.createElement('td'); td.colSpan = 2; td.className = 'combo'; td.textContent = izq; tr.append(td);
    } else {
      for (const t of [izq, der]) { const td = document.createElement('td'); td.textContent = t; tr.append(td); }
    }
    cuerpo.append(tr);
  }
}

// Ilumina en la guía el gesto que se está viendo en cada mano.
const vistos = { izquierda: null, derecha: null };
export function estadoAccesorios({ luz, silencio }) {
  $('g-estado-luz').textContent = `${luz ? 'encendida' : 'apagada'} · sonido ${silencio ? 'silenciado' : 'activo'}`;
}

export function resaltarGuia(mano, gesto) {
  if (vistos[mano] === gesto) return;
  vistos[mano] = gesto;
  for (const tr of document.querySelectorAll('#g-leyenda-cuerpo tr')) {
    const celdas = tr.querySelectorAll('td');
    const i = mano === 'izquierda' ? 0 : 1;
    if (tr.dataset.gesto.startsWith('par_')) continue;
    celdas[i]?.classList.toggle('activo', tr.dataset.gesto === gesto);
  }
}

export function ajustarLienzo(canvas, ancho, alto) {
  canvas.width = ancho; canvas.height = alto;
  $('g-visor').style.setProperty('--ar', `${ancho} / ${alto}`);   // conserva la relación de aspecto del video
  $('g-visor').style.setProperty('--arn', String(ancho / alto));   // para limitar el ancho por la altura disponible
}
