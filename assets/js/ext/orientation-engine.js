// Motor de orientación: funciones PURAS (sin DOM, sin red, sin reloj). Reutilizable en CONTROL.
//
// Entrada: muestras de DeviceOrientationEvent { alpha, beta, gamma } en grados, la calibración
// neutral y la configuración. Salida: el candidato de comando (o null en neutral, o 'conflicto').
//
// Ejes del teléfono (en vertical, pantalla hacia el usuario):
//   alpha (eje Z): rotación horizontal, 0…360°, crece al girar en sentido antihorario visto desde arriba.
//   beta  (eje X): inclinación delante/atrás, −180…180°, disminuye al inclinar la parte superior hacia delante.
//   gamma (eje Y): inclinación lateral, −90…90°, crece al inclinar hacia la derecha.
// Los signos se validan con el teléfono real; si alguno sale al revés se invierte en la configuración.

// Lleva un ángulo a (−180, 180].
export function normalizar(a) {
  let r = ((a + 180) % 360 + 360) % 360 - 180;
  if (r === -180) r = 180;
  return r;
}

// Diferencia circular b − a, en (−180, 180]. Ej.: de 359° a 1° son +2°, no −358°.
export const diferencia = (a, b) => normalizar(b - a);

const finito = v => typeof v === 'number' && Number.isFinite(v);
export const muestraValida = m => Boolean(m) && finito(m.alpha) && finito(m.beta) && finito(m.gamma);

// Pantalla: solo se usa en vertical (0°). En horizontal o boca abajo los ejes cambian y se invalida.
export const pantallaValida = angulo => normalizar(angulo ?? 0) === 0;

// Promedio de muestras en reposo. alpha se promedia con vectores unitarios (respeta el cruce 359°/0°).
// Devuelve null si hay muestras inválidas o el teléfono se movió demasiado.
export function calibrar(muestras, maxRuido = 3) {
  if (!Array.isArray(muestras) || muestras.length === 0 || !muestras.every(muestraValida)) return null;
  const n = muestras.length;
  const beta = muestras.reduce((s, m) => s + m.beta, 0) / n;
  const gamma = muestras.reduce((s, m) => s + m.gamma, 0) / n;
  const sx = muestras.reduce((s, m) => s + Math.cos(m.alpha * Math.PI / 180), 0);
  const sy = muestras.reduce((s, m) => s + Math.sin(m.alpha * Math.PI / 180), 0);
  const alpha = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
  const ruido = Math.max(...muestras.map(m => Math.max(
    Math.abs(m.beta - beta), Math.abs(m.gamma - gamma), Math.abs(diferencia(alpha, m.alpha)))));
  if (ruido > maxRuido) return null;
  return { alpha, beta, gamma, ruido };
}

// Orientación relativa a la neutral (grados). dAlpha usa la diferencia circular.
export function relativa(muestra, neutral) {
  if (!muestraValida(muestra) || !neutral) return null;
  return {
    dAlpha: diferencia(neutral.alpha, muestra.alpha),
    dBeta: normalizar(muestra.beta - neutral.beta),
    dGamma: muestra.gamma - neutral.gamma,
  };
}

// Filtro exponencial sobre la orientación relativa (alpha ya es relativa, sin saltos de 360°).
export function filtrar(previa, actual, k) {
  if (!actual) return null;
  if (!previa) return { ...actual };
  return {
    dAlpha: normalizar(previa.dAlpha + k * diferencia(previa.dAlpha, actual.dAlpha)),
    dBeta: previa.dBeta + k * (actual.dBeta - previa.dBeta),
    dGamma: previa.dGamma + k * (actual.dGamma - previa.dGamma),
  };
}

// Clasifica la orientación relativa. previo = candidato anterior (para la histéresis).
// Devuelve { candidato: clave | null | 'conflicto', ejes } donde null = neutral.
export function clasificar(rel, cfg, previo = null) {
  if (!rel) return { candidato: 'invalido', ejes: [] };
  const umbral = (claves, zona) => (claves.includes(previo) ? zona - cfg.histeresis : zona);
  const b = -rel.dBeta * cfg.signoBeta;   // + = hacia delante
  const g = rel.dGamma * cfg.signoGamma;  // + = hacia la derecha
  const a = rel.dAlpha * cfg.signoAlpha;  // + = rotación a la izquierda

  const ejes = [];
  const uB = umbral(['adelante', 'atras'], cfg.zonaOrugas);
  if (Math.abs(b) >= uB) ejes.push(b > 0 ? 'adelante' : 'atras');
  const uG = umbral(['izquierda', 'derecha'], cfg.zonaOrugas);
  if (Math.abs(g) >= uG) ejes.push(g > 0 ? 'derecha' : 'izquierda');
  const uA = umbral(['cabina_izquierda', 'cabina_derecha'], cfg.zonaCabina);
  if (Math.abs(a) >= uA) ejes.push(a > 0 ? 'cabina_izquierda' : 'cabina_derecha');

  if (ejes.length === 0) return { candidato: null, ejes };
  if (ejes.length > 1) return { candidato: 'conflicto', ejes };
  return { candidato: ejes[0], ejes };
}
