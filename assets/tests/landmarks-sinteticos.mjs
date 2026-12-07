// Genera 21 landmarks sintéticos de una mano. Coordenadas del fotograma ORIGINAL (sin espejo),
// x,y en 0..1 (y crece hacia abajo). `inclinacion` = grados hacia la derecha DEL USUARIO (con espejo, x decrece).
// Cada dedo: [mcp, pip, dip, tip] a lo largo de una dirección; plegado = la punta vuelve hacia la palma.
const RAD = Math.PI / 180;

export function mano({ extendidos = { indice: true, medio: true, anular: true, menique: true }, pulgar = true,
                      pinza = false, roll = 0, dz = 0, escala = 1, espejo = true, cx = 0.5, cy = 0.6 } = {}) {
  const L = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  const palma = 0.18 * escala;
  const rot = (vx, vy) => {                                  // gira el vector `roll` grados (+ = derecha del usuario)
    const a = (espejo ? -roll : roll) * RAD;                 // en el fotograma original la derecha del usuario es −x
    return { x: vx * Math.cos(a) - vy * Math.sin(a), y: vx * Math.sin(a) + vy * Math.cos(a) };
  };
  const poner = (i, vx, vy, z = 0) => { const r = rot(vx, vy); L[i] = { x: cx + r.x, y: cy + r.y, z }; };

  poner(0, 0, 0, 0);                                          // muñeca
  // MCP de cada dedo a lo ancho de la palma (dirección «arriba» = −y)
  const base = { indice: -0.45, medio: 0, anular: 0.35, menique: 0.7 };
  const idx = { indice: 5, medio: 9, anular: 13, menique: 17 };
  for (const [d, i] of Object.entries(idx)) {
    const ancho = base[d] * palma * 0.55;
    const largo = (d === 'medio' ? 1 : 0.95) * palma;
    poner(i, ancho, -largo, d === 'medio' ? dz * palma : 0);        // MCP
    if (extendidos[d]) {                                             // dedo recto hacia arriba
      for (let k = 1; k <= 3; k++) poner(i + k, ancho, -largo - k * palma * 0.32, d === 'medio' ? dz * palma : 0);
    } else {                                                         // dedo plegado: PIP sube, DIP y punta regresan
      poner(i + 1, ancho, -largo - palma * 0.30);
      poner(i + 2, ancho, -largo - palma * 0.10);
      poner(i + 3, ancho, -largo + palma * 0.12);
    }
  }
  // Pulgar: base cerca de la muñeca, hacia el lado
  poner(1, -0.25 * palma, -0.15 * palma); poner(2, -0.45 * palma, -0.32 * palma);
  if (pulgar) { poner(3, -0.70 * palma, -0.45 * palma); poner(4, -0.95 * palma, -0.58 * palma); }
  else { poner(3, -0.30 * palma, -0.55 * palma); poner(4, -0.15 * palma, -0.60 * palma); }
  if (pinza) {                                                       // punta del pulgar junto a la del índice
    const i8 = L[8];
    L[4] = { x: i8.x + 0.004, y: i8.y + 0.004, z: 0 };
    if (!extendidos.indice) L[8] = { ...L[8] };
  }
  return L;
}

export const SOLO = d => ({ indice: d === 'indice' || d === 'v', medio: d === 'v', anular: false, menique: false });
