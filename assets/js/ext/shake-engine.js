// Motor de sacudidas: funciones PURAS (sin DOM, sin red; el tiempo llega en cada muestra).
//
// Una sacudida vertical tiene dos fases: la primera (el impulso) y el frenado en sentido contrario.
//   arriba: aceleración vertical > +umbral  y luego < −umbralFrenado  -> 'arriba'
//   abajo:  aceleración vertical < −umbral  y luego > +umbralFrenado  -> 'abajo'
// El frenado debe llegar dentro de la ventana [ventanaMinMs, ventanaMaxMs]. El frenado NO cuenta
// como otra orden: tras reconocer una sacudida hay un bloqueo (bloqueoMs) donde se ignora todo.

const RAD = Math.PI / 180;
const G = 9.80665;
const finito = v => typeof v === 'number' && Number.isFinite(v);
export const vectorValido = v => Boolean(v) && finito(v.x) && finito(v.y) && finito(v.z);

// Fila 3 de la matriz de rotación del dispositivo (W3C: R = Rz(alpha)·Rx(beta)·Ry(gamma)).
// Convierte un vector del marco del teléfono a su componente sobre el eje vertical del mundo (+ = arriba).
export function filaVertical(beta, gamma) {
  const b = beta * RAD, g = gamma * RAD;
  return { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) };
}

export function proyectarVertical(acel, beta, gamma) {
  const f = filaVertical(beta, gamma);
  return f.x * acel.x + f.y * acel.y + f.z * acel.z;
}

// Gravedad esperada en el marco del teléfono según su orientación (lo que mediría en reposo).
export function gravedadEstimada(beta, gamma) {
  const f = filaVertical(beta, gamma);
  return { x: f.x * G, y: f.y * G, z: f.z * G };
}

// Aceleración lineal (sin gravedad). Usa `acceleration` si existe; si es null, la estima restando la
// gravedad calculada con la orientación a `accelerationIncludingGravity`. signoGravedad corrige
// navegadores que reportan la gravedad con el signo invertido (se detecta al validar).
export function aceleracionLineal(muestra, signoGravedad = 1) {
  if (vectorValido(muestra.acel)) return { ...muestra.acel, origen: 'acceleration' };
  if (!vectorValido(muestra.acelG) || !finito(muestra.beta) || !finito(muestra.gamma)) return null;
  const g = gravedadEstimada(muestra.beta, muestra.gamma);
  const s = signoGravedad;
  return { x: s * muestra.acelG.x - g.x, y: s * muestra.acelG.y - g.y, z: s * muestra.acelG.z - g.z, origen: 'estimada' };
}

// Valida la estimación de gravedad con el teléfono quieto. Devuelve { fiable, signo, error }.
export function validarGravedad(muestras, maxError = 1.5) {
  const usables = (muestras ?? []).filter(m => vectorValido(m.acelG) && finito(m.beta) && finito(m.gamma));
  if (usables.length < 5) return { fiable: false, signo: 1, error: Infinity };
  const err = s => usables.reduce((acc, m) => {
    const g = gravedadEstimada(m.beta, m.gamma);
    return acc + Math.hypot(s * m.acelG.x - g.x, s * m.acelG.y - g.y, s * m.acelG.z - g.z);
  }, 0) / usables.length;
  const e1 = err(1), e2 = err(-1);
  const signo = e2 < e1 ? -1 : 1;
  const error = Math.min(e1, e2);
  return { fiable: error <= maxError, signo, error };
}

export const ESTADO_INICIAL = Object.freeze({ fase: 'reposo', dir: null, inicio: 0, hasta: 0, v: 0 });

// Paso de la máquina de estados. estado: el devuelto por la llamada anterior (o ESTADO_INICIAL).
// muestra: { t, vertical } con t en ms monotónicos y vertical en m/s² (+ = arriba).
// Devuelve { estado, evento: 'arriba' | 'abajo' | null, enCurso }.
export function paso(estado, muestra, cfg) {
  const t = muestra.t;
  if (!finito(t) || !finito(muestra.vertical)) {
    return { estado: { ...ESTADO_INICIAL }, evento: null, enCurso: false };
  }
  const v = estado.fase === 'reposo' && estado.v === 0 ? muestra.vertical
    : estado.v + cfg.filtro * (muestra.vertical - estado.v);
  const base = { ...estado, v };

  if (estado.fase === 'bloqueo') {
    if (t < estado.hasta) return { estado: base, evento: null, enCurso: true };
    return { estado: { ...ESTADO_INICIAL, v }, evento: null, enCurso: false };
  }

  if (estado.fase === 'impulso') {
    const dt = t - estado.inicio;
    const frenado = estado.dir === 'arriba' ? v <= -cfg.umbralFrenado : v >= cfg.umbralFrenado;
    if (frenado && dt >= cfg.ventanaMinMs && dt <= cfg.ventanaMaxMs) {
      return { estado: { ...base, fase: 'bloqueo', hasta: t + cfg.bloqueoMs }, evento: estado.dir, enCurso: true };
    }
    if (frenado && dt < cfg.ventanaMinMs) {
      // Frenado demasiado rápido: era ruido. Se descarta y se espera a que pase.
      return { estado: { ...base, fase: 'bloqueo', hasta: t + cfg.ventanaMaxMs }, evento: null, enCurso: true };
    }
    if (dt > cfg.ventanaMaxMs) {
      // Sin frenado a tiempo: no es sacudida. Breve espera para no tomar el frenado tardío como orden.
      return { estado: { ...base, fase: 'bloqueo', hasta: t + cfg.ventanaMaxMs }, evento: null, enCurso: true };
    }
    return { estado: base, evento: null, enCurso: true };
  }

  // reposo
  if (v >= cfg.umbral) return { estado: { ...base, fase: 'impulso', dir: 'arriba', inicio: t }, evento: null, enCurso: true };
  if (v <= -cfg.umbral) return { estado: { ...base, fase: 'impulso', dir: 'abajo', inicio: t }, evento: null, enCurso: true };
  return { estado: base, evento: null, enCurso: false };
}
