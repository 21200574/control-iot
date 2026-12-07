// Motor de gestos: funciones PURAS (sin DOM, sin red, sin reloj). Reutilizable en CONTROL.
//
// Gestos MUY simples: se cuentan los dedos levantados de cada mano (índice, medio, anular, meñique).
//   1 dedo · 2 dedos · 3 dedos · mano abierta (4–5 dedos) · puño (0 dedos)
// No importa la posición ni la orientación de la mano; tampoco qué dedos exactos se levantan.
// El pulgar no se cuenta (es el que peor detectan las cámaras de baja calidad).
//
// Entrada: 21 landmarks de MediaPipe [{x,y,z}] (x,y en 0..1 del fotograma ORIGINAL), la mano del
// USUARIO ('izquierda'|'derecha') y la configuración. Salida: un gesto candidato.
// Nunca decide enviar nada: eso es de command-controller.js.
//
// Índices: 0 muñeca · 1–4 pulgar · 5–8 índice · 9–12 medio · 13–16 anular · 17–20 meñique.
// Geometría usada:
//   * palma = distancia 0→9 (escala; descarta manos demasiado lejos).
//   * dedo levantado = la punta está más lejos de la muñeca que su articulación PIP × factor
//     y el ángulo en la PIP es amplio (dedo recto). Funciona con la mano en cualquier orientación.
//   * vector 0→9 (inclinación) y distancia 4–8 / palma se calculan como diagnóstico.

export const GESTOS = ['uno', 'dos', 'tres', 'abierta', 'puno', 'ambiguo'];
const POR_CONTEO = ['puno', 'uno', 'dos', 'tres', 'abierta'];

const DEDOS = { indice: [5, 6, 7, 8], medio: [9, 10, 11, 12], anular: [13, 14, 15, 16], menique: [17, 18, 19, 20] };
const RAD = 180 / Math.PI;

const punto = (l, i, aspecto) => ({ x: l[i].x * aspecto, y: l[i].y });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function angulo(a, b, c) {           // ángulo en b entre los segmentos b→a y b→c, en grados
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const m = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (m === 0) return 0;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / m));
  return Math.acos(cos) * RAD;
}

export const valido = l => Array.isArray(l) && l.length === 21 && l.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y));

export function medidas(landmarks, cfg, aspecto = 1) {
  const P = i => punto(landmarks, i, aspecto);
  const muneca = P(0);
  const palma = dist(muneca, P(9));
  const dedos = {};
  for (const [nombre, [mcp, pip, dip, tip]] of Object.entries(DEDOS)) {
    const lejos = dist(muneca, P(tip)) >= dist(muneca, P(pip)) * cfg.factorExtendido;
    dedos[nombre] = lejos && angulo(P(mcp), P(pip), P(dip)) >= cfg.anguloExtendido;
  }
  const dx = (landmarks[9].x - landmarks[0].x) * aspecto * (cfg.espejo ? -1 : 1);
  return {
    palma,
    dedos,
    extendidos: Object.values(dedos).filter(Boolean).length,
    inclinacion: Math.atan2(dx, -(landmarks[9].y - landmarks[0].y)) * RAD,   // vector 0→9; 0 = dedos arriba
    pinza: palma > 0 ? dist(P(4), P(8)) / palma : Infinity,
  };
}

// Calibración / comprobación: con la mano ABIERTA deben verse los 4 dedos. Devuelve lo detectado.
export function calibrar(landmarks, cfg, aspecto = 1) {
  if (!valido(landmarks)) return null;
  const m = medidas(landmarks, cfg, aspecto);
  if (m.palma < cfg.palmaMinima) return null;
  return { extendidos: m.extendidos, palma: m.palma, inclinacion: m.inclinacion };
}

// Devuelve { mano, gesto, ambiguo, motivo, medidas }. calibracion y previo se aceptan por compatibilidad.
export function clasificarMano(landmarks, mano, cfg, calibracion = null, previo = null, aspecto = 1) {
  const ambiguo = (motivo, m = null) => ({ mano, gesto: 'ambiguo', ambiguo: true, motivo, medidas: m });
  if (mano !== 'izquierda' && mano !== 'derecha') return ambiguo('lateralidad no válida');
  if (!valido(landmarks)) return ambiguo('landmarks no válidos');
  const m = medidas(landmarks, cfg, aspecto);
  if (m.palma < cfg.palmaMinima) return ambiguo('mano demasiado lejos', m);
  return { mano, gesto: POR_CONTEO[m.extendidos], ambiguo: false, motivo: '', medidas: m };
}

// Ambos puños = DETENER inmediato (lo usa command-controller.js).
export const ambosPunos = (izq, der) => izq?.gesto === 'puno' && der?.gesto === 'puno';
